module.exports = async function (context, eventHubMessages) {
    const docs = [];

    eventHubMessages.forEach((message, i) => {
        let data = message;

        // Parse JSON if the Event Hub message is a string
        if (typeof data === "string") {
            try {
                data = JSON.parse(data);
            } catch (err) {
                context.log.error("Invalid JSON, skipped:", message);
                return;
            }
        }

        const temperature = Number(data.temperature);
        const humidity = Number(data.humidity);

        // Skip invalid readings
        if (!Number.isFinite(temperature) ||
            !Number.isFinite(humidity) ||
            humidity < 0 ||
            humidity > 100) {
            context.log.error("Invalid temperature or humidity:", data);
            return;
        }

        // Get device ID from IoT Hub system properties
        const props =
            (context.bindingData.systemPropertiesArray || [])[i] || {};

        const deviceId =
            props["iothub-connection-device-id"] ||
            data.deviceId ||
            "unknown";

        // Calculate dew point
        let dewPoint = null;
        let status = "UNKNOWN";

        if (humidity > 0) {
            const g =
                Math.log(humidity / 100) +
                (17.62 * temperature) / (243.12 + temperature);

            const calculatedDewPoint =
                (243.12 * g) / (17.62 - g);

            dewPoint = Number(calculatedDewPoint.toFixed(2));

            // S13 dew point status
            if (dewPoint < 10) {
                status = "DRY";
            } else if (dewPoint < 20) {
                status = "NORMAL";
            } else {
                status = "CONDENSATION RISK";
            }
        }

        // S13 high-temperature threshold: strictly greater than 45°C
        const highTemp = temperature > 45;

        const receivedAt = new Date().toISOString();

        const doc = {
            id: `${context.invocationId}-${i}`,
            deviceId: deviceId,
            scenario: data.scenario || "S13",
            temperature: temperature,
            humidity: humidity,
            dewPoint: dewPoint,
            status: status,
            highTemp: highTemp,
            msgCount: data.msgCount || null,
            timestamp: data.timestamp || null,
            receivedAt: receivedAt
        };

        docs.push(doc);
    });

    // Save readings to Cosmos DB
    context.bindings.outputDocuments = docs;

    // Broadcast readings to the dashboard through SignalR
    context.bindings.signalRMessages = docs.map(doc => ({
        target: "newReading",
        arguments: [{
            deviceId: doc.deviceId,
            scenario: doc.scenario,
            temperature: doc.temperature,
            humidity: doc.humidity,
            dewPoint: doc.dewPoint,
            status: doc.status,
            highTemp: doc.highTemp,
            receivedAt: doc.receivedAt
        }]
    }));

    context.log(`Saved and broadcast ${docs.length} S13 reading(s)`);
};


