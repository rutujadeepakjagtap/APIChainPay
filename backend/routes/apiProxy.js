// Proxy route that verifies signatures, forwards requests, and settles micropayments.
const express = require("express");

const {
  describeGatewayError,
  ensureEscrowBalance,
  ensureFreshRequest,
  forwardApiRequest,
  getApiBySlug,
  recordUsage,
  verifySignedPayload,
} = require("../gateway");

const router = express.Router();

router.post("/:slug", async (req, res) => {
  try {
    const { user, payload, signature } = req.body || {};

    if (!user || !payload || !signature) {
      return res.status(400).json({
        success: false,
        message: "The request must include user, payload, and signature fields.",
      });
    }

    const api = await getApiBySlug(req.params.slug);

    if (!api || !api.active) {
      return res.status(404).json({
        success: false,
        message: "The requested API is not registered or is currently inactive.",
      });
    }

    if (Number(payload.apiId) !== api.id || payload.endpoint !== api.endpoint) {
      return res.status(400).json({
        success: false,
        message: "Signed payload metadata does not match the selected API route.",
      });
    }

    if (!verifySignedPayload(user, payload, signature)) {
      return res.status(401).json({
        success: false,
        message: "Wallet signature verification failed.",
      });
    }

    ensureFreshRequest(payload);
    const walletBalance = await ensureEscrowBalance(user, BigInt(api.pricePerCall));
    const upstreamResponse = await forwardApiRequest(api, payload.body);

    if (!upstreamResponse.ok) {
      return res.status(upstreamResponse.status).json({
        success: false,
        charged: false,
        message: "The upstream API failed, so no onchain charge was executed.",
        result: upstreamResponse.data,
      });
    }

    const settlement = await recordUsage(user, api.id, payload);

    return res.json({
      success: true,
      charged: true,
      api,
      escrowBalanceBeforeCharge: walletBalance.toString(),
      settlement,
      result: upstreamResponse.data,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: describeGatewayError(error, "processing the paid API request"),
    });
  }
});

module.exports = router;
