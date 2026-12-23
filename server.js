
const express = require("express");
const path = require("path");
const multer = require("multer");

const app = express();
const PORT = process.env.PORT || 3000;

const TEXT_MODEL =
  "bytedance/seedance-2.5/flash/text-to-video";

const IMAGE_MODEL =
  "bytedance/seedance-2.5/flash/image-to-video";

const jobs = new Map();

const falPromise = import("@fal-ai/client").then(({ fal }) => {
  fal.config({ credentials: process.env.FAL_KEY });
  return fal;
});

app.use(express.json({ limit: "15mb" }));
app.use(express.static(path.join(__dirname, "public")));

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 30 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const allowed = [
      "image/jpeg",
      "image/png",
      "image/webp"
    ];
    cb(null, allowed.includes(file.mimetype));
  }
});

app.get("/api/health", (req, res) => {
  res.json({
    ok: true,
    app: "Kavin AI Video Studio",
    mode: "Text + Image to Video"
  });
});

app.post("/api/generate", upload.single("photo"), async (req, res) => {
  try {
    if (!process.env.FAL_KEY) {
      return res.status(500).json({
        ok: false,
        message: "FAL_KEY is missing in Render."
      });
    }

    const {
      mode = "text",
      prompt = "",
      duration = "5",
      resolution = "720p"
    } = req.body || {};

    if (mode !== "text" && mode !== "image") {
      return res.status(400).json({
        ok: false,
        message: "Invalid video mode."
      });
    }

    if (!prompt.trim()) {
      return res.status(400).json({
        ok: false,
        message: "Please enter a video prompt."
      });
    }

    const fal = await falPromise;

    let model;
    let input;

    if (mode === "image") {
      if (!req.file) {
        return res.status(400).json({
          ok: false,
          message: "Please upload a photo."
        });
      }

      model = IMAGE_MODEL;

      const imageBlob = new Blob(
        [req.file.buffer],
        { type: req.file.mimetype }
      );

      const imageUrl = await fal.storage.upload(imageBlob);

      input = {
        image_url: imageUrl,
        prompt,
        duration: String(duration),
        resolution,
        generate_audio: true,
        output_format: "mp4"
      };
    } else {
      model = TEXT_MODEL;

      input = {
        prompt,
        duration: String(duration),
        resolution,
        aspect_ratio: req.body.aspect_ratio || "9:16",
        generate_audio: true,
        output_format: "mp4"
      };
    }

    const job = await fal.queue.submit(model, { input });

    if (!job.request_id) {
      throw new Error("No request ID returned from fal.ai.");
    }

    jobs.set(job.request_id, model);

    res.json({
      ok: true,
      status: "queued",
      request_id: job.request_id,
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
    const id = req.params.id;
    const model = jobs.get(id);

    if (!model) {
      return res.status(404).json({
        ok: false,
        message: "Job not found. Please submit again."
      });
    }

    const fal = await falPromise;

    const statusData = await fal.queue.status(model, {
      requestId: id,
      logs: true
    });

    if (statusData.status === "COMPLETED") {
      const result = await fal.queue.result(model, {
        requestId: id
      });

      jobs.delete(id);

      return res.json({
        ok: true,
        status: "COMPLETED",
        video: result.data.video?.url || null
      });
    }

    if (statusData.status === "FAILED") {
      jobs.delete(id);

      return res.json({
        ok: false,
        status: "FAILED",
        message: "Video generation failed."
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

app.get("*", (req, res) => {
  res.sendFile(path.join(__dirname, "index.html"));
});

app.listen(PORT, () => {
  console.log("Kavin AI Video Studio running on port " + PORT);
});
