const express = require("express");
const path = require("path");

const app = express();
const PORT = process.env.PORT || 3000;

const FAL_MODEL = "bytedance/seedance-2.5/flash/text-to-video";
const FAL_URL = `https://queue.fal.run/${FAL_MODEL}`;

app.use(express.json({ limit: "15mb" }));
app.use(express.static(path.join(__dirname, "public")));

app.get("/api/health", (_req, res) => {
  res.json({
    ok: true,
    app: "Kavin AI Video Studio",
    mode: "live"
  });
});

app.post("/api/generate", async (req, res) => {
  try {
    if (!process.env.FAL_KEY) {
      return res.status(500).json({
        ok: false,
        message: "FAL_KEY is missing in Render."
      });
    }

    const {
      prompt,
      aspect_ratio = "9:16",
      duration = "5",
      resolution = "720p"
    } = req.body;

    if (!prompt || !prompt.trim()) {
      return res.status(400).json({
        ok: false,
        message: "Please enter a video prompt."
      });
    }

    const submit = await fetch(FAL_URL, {
      method: "POST",
      headers: {
        "Authorization": `Key ${process.env.FAL_KEY}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        prompt,
        aspect_ratio,
        duration: String(duration),
        resolution,
        generate_audio: true,
        output_format: "mp4"
      })
    });

    const job = await submit.json();

    if (!submit.ok) {
      return res.status(submit.status).json({
        ok: false,
        message: job.detail || job.message || "Fal API request failed."
      });
    }

    const requestId = job.request_id;

    if (!requestId) {
      return res.status(500).json({
        ok: false,
        message: "No request ID returned."
      });
    }

    res.json({
      ok: true,
      status: "queued",
      request_id: requestId,
      message: "Video generation started."
    });

  } catch (error) {
    res.status(500).json({
      ok: false,
      message: error.message
    });
  }
});

app.get("/api/status/:id", async (req, res) => {
  try {
    const headers = {
      "Authorization": `Key ${process.env.FAL_KEY}`
    };

    const id = encodeURIComponent(req.params.id);

    const statusResponse = await fetch(
      `${FAL_URL}/requests/${id}/status`,
      { headers }
    );

    const statusData = await statusResponse.json();

    if (!statusResponse.ok) {
      return res.status(statusResponse.status).json(statusData);
    }

    if (statusData.status === "COMPLETED") {
      const resultResponse = await fetch(
        `${FAL_URL}/requests/${id}`,
        { headers }
      );

      const result = await resultResponse.json();

      return res.json({
        ok: true,
        status: "COMPLETED",
        video: result.video?.url || null,
        result
      });
    }

    res.json({
      ok: true,
      status: statusData.status
    });

  } catch (error) {
    res.status(500).json({
      ok: false,
      message: error.message
    });
  }
});

app.get("*", (_req, res) => {
  res.sendFile(path.join(__dirname, "index.html"));
});

app.listen(PORT, () => {
  console.log(`Kavin AI Video Studio running on ${PORT}`);
});
