
module.exports = async function (context, req) {
    try {
        // Get the latest 20 readings from Cosmos DB
        const readings = context.bindings.readings || [];

        context.log(`Retrieved ${readings.length} readings from Cosmos DB`);

        context.res = {
            status: 200,
            headers: {
                "Content-Type": "application/json"
            },
            body: {
                readings: readings
            }
        };

    } catch (error) {
        context.log.error("Error retrieving readings:", error);

        context.res = {
            status: 500,
            body: {
                error: "Failed to retrieve sensor readings"
            }
        };
    }
};
