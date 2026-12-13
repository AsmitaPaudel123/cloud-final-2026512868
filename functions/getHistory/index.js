module.exports = async function (context, req) {
    const readings = context.bindings.history || [];

    context.log(`getHistory: ${readings.length} readings from ${req.query.from} to ${req.query.to}`);

    context.res = {
        status: 200,
        headers: { "Content-Type": "application/json" },
        body: {
            from: req.query.from,
            to: req.query.to,
            count: readings.length,
            readings: readings
        }
    };
};
