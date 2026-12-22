// Express entrypoint exposing the marketplace, history indexer, and demo provider APIs.
const path = require("path");

require("dotenv").config({ path: path.resolve(__dirname, "..", ".env") });

const cors = require("cors");
const express = require("express");

const apiProxyRouter = require("./routes/apiProxy");
const {
  describeGatewayError,
  getReadinessStatus,
  getUsageHistory,
  getWalletSnapshot,
  listApis,
} = require("./gateway");

const app = express();
const port = Number(process.env.BACKEND_PORT || 4000);

const WEATHER_FIXTURES = {
  mumbai: { temperatureC: 31, condition: "Humid haze", humidity: 78, windKph: 12 },
  london: { temperatureC: 16, condition: "Light rain", humidity: 82, windKph: 18 },
  delhi: { temperatureC: 34, condition: "Sunny", humidity: 36, windKph: 9 },
  newyork: { temperatureC: 20, condition: "Partly cloudy", humidity: 61, windKph: 14 },
};

const SENTIMENT_FIXTURES = {
  btc: { score: 74, sentiment: "bullish", summary: "Buy-side pressure is leading today's tape." },
  eth: { score: 68, sentiment: "constructive", summary: "Steady momentum with moderate volatility." },
  op: { score: 61, sentiment: "neutral", summary: "Sideways trading with light derivatives activity." },
};

app.use(
  cors({
    origin: "*",
  })
);
app.use(express.json());

function buildHealthPayload(readiness) {
  const isReady = readiness.rpc.ok && readiness.contracts.ready;

  return {
    success: true,
    live: true,
    ready: isReady,
    service: "APIChainPay Gateway",
    ...readiness,
  };
}

app.get("/api/health", async (req, res) => {
  const readiness = await getReadinessStatus();
  res.json(buildHealthPayload(readiness));
});

app.get("/api/ready", async (req, res) => {
  const readiness = await getReadinessStatus();
  const payload = buildHealthPayload(readiness);

  res.status(payload.ready ? 200 : 503).json(payload);
});

app.get("/api/listings", async (req, res) => {
  try {
    const apis = await listApis();
    res.json({
      success: true,
      apis,
    });
  } catch (error) {
    res.status(503).json({
      success: false,
      message: describeGatewayError(error, "loading API listings"),
    });
  }
});

app.get("/api/history/:address", async (req, res) => {
  try {
    const history = await getUsageHistory(req.params.address);
    res.json({
      success: true,
      history,
    });
  } catch (error) {
    res.status(503).json({
      success: false,
      message: describeGatewayError(error, "loading usage history"),
    });
  }
});

app.get("/api/balance/:address", async (req, res) => {
  try {
    const snapshot = await getWalletSnapshot(req.params.address);
    res.json({
      success: true,
      snapshot,
    });
  } catch (error) {
    res.status(503).json({
      success: false,
      message: describeGatewayError(error, "loading wallet balances"),
    });
  }
});

app.use("/api/proxy", apiProxyRouter);

app.post("/provider/weather", (req, res) => {
  const city = String(req.body?.city || "Mumbai").replace(/\s+/g, "").toLowerCase();
  const weather = WEATHER_FIXTURES[city] || {
    temperatureC: 27,
    condition: "Clear",
    humidity: 54,
    windKph: 10,
  };

  res.json({
    provider: "APIChainPay Weather Oracle",
    city: req.body?.city || "Mumbai",
    forecast: weather,
    generatedAt: new Date().toISOString(),
  });
});

app.post("/provider/sentiment", (req, res) => {
  const ticker = String(req.body?.ticker || "ETH").toLowerCase();
  const sentiment = SENTIMENT_FIXTURES[ticker] || {
    score: 57,
    sentiment: "mixed",
    summary: "Signal confidence is low for this pair at the moment.",
  };

  res.json({
    provider: "APIChainPay Sentiment Feed",
    ticker: (req.body?.ticker || "ETH").toUpperCase(),
    insight: sentiment,
    generatedAt: new Date().toISOString(),
  });
});

app.listen(port, () => {
  console.log(`APIChainPay backend listening on http://127.0.0.1:${port}`);
});
