const express = require("express");
const path = require("path");
const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json({ limit: "15mb" }));
app.use(express.static(path.join(__dirname, "public")));

app.get("/api/health", (_req, res) => {
  res.json({ ok: true, app: "Kavin AI Video Studio", mode: "demo" });
});

// Secure fal.ai integration will be added in the next stage.
// Keep FAL_KEY on the server only; never expose it to browser JavaScript.
app.post("/api/generate", (_req, res) => {
  res.status(501).json({
    ok: false,
    mode: "demo",
    message: "Video generation API is not connected yet."
  });
});

app.get("*", (_req, res) => {
  res.sendFile(path.join(__dirname, "public", "index.html"));
});

app.listen(PORT, () => console.log(`Kavin AI Video Studio running on ${PORT}`));
