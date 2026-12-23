
const express = require("express");
const multer = require("multer");
const path = require("path");
const { File } = require("node:buffer");

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json());
app.use(express.static(__dirname));

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 30 * 1024 * 1024,
    files: 2
  }
});

let falClient;
const jobs = new Map();

async function getFal() {
  if (!process.env.FAL_KEY) {
    throw new Error("FAL_KEY is not configured in Render Environment.");
  }

  if (!falClient) {
    const module = await import("@fal-ai/client");
    falClient = module.fal;

    falClient.config({
      credentials: process.env.FAL_KEY
    });
  }

  return falClient;
}

app.get("/", (req, res) => {
  res.sendFile(path.join(__dirname, "index.html"));
});

app.post(
  "/api/generate",
  upload.fields([
    { name: "image1", maxCount: 1 },
    { name: "image2", maxCount: 1 }
  ]),
  async (req, res) => {
    try {
      const fal = await getFal();

      const prompt = String(req.body.prompt || "").trim();
      const duration = String(req.body.duration || "5");
      const resolution = String(req.body.resolution || "720p");
      const aspectRatio = String(req.body.aspect_ratio || "9:16");

      if (!prompt) {
        return res.status(400).json({
          error: "Please enter a video prompt."
        });
      }

      if (!/^(4|5|6|7|8|9|10|11|12|13|14|15|16|17|18|19|20|21|22|23|24|25|26|27|28|29|30)$/.test(duration)) {
        return res.status(400).json({
          error: "Duration must be between 4 and 30 seconds."
        });
      }

      if (!["480p", "720p"].includes(resolution)) {
        return res.status(400).json({
          error: "Resolution must be 480p or 720p."
        });
      }

      if (!["9:16", "16:9", "1:1", "4:3", "3:4", "21:9", "auto"].includes(aspectRatio)) {
        return res.status(400).json({
          error: "Invalid aspect ratio."
        });
      }

      const files = req.files || {};
      const firstImage = files.image1?.[0];
      const secondImage = files.image2?.[0];

      let model;
      let input;

      if (firstImage) {
        model = "bytedance/seedance-2.5/flash/image-to-video";

        const firstFile = new File(
          [firstImage.buffer],
          firstImage.originalname,
          { type: firstImage.mimetype }
        );

        const firstUrl = await fal.storage.upload(firstFile);

        input = {
          prompt,
          image_url: firstUrl,
          duration,
          resolution,
          generate_audio: true
        };

        if (secondImage) {
          const secondFile = new File(
            [secondImage.buffer],
            secondImage.originalname,
            { type: secondImage.mimetype }
          );

          const secondUrl = await fal.storage.upload(secondFile);
          input.end_image_url = secondUrl;
        }
      } else {
        model = "bytedance/seedance-2.5/flash/text-to-video";

        input = {
          prompt,
          duration,
          resolution,
          aspect_ratio: aspectRatio,
          generate_audio: true
        };
      }

      const result = await fal.queue.submit(model, { input });

      jobs.set(result.request_id, {
        model,
        createdAt: Date.now()
      });

      return res.json({
        success: true,
        id: result.request_id,
        request_id: result.request_id,
        message: "Video generation started."
      });

    } catch (error) {
      console.error("Generation error:", error);

      return res.status(500).json({
        error: error.message || "Video generation failed."
      });
    }
  }
);

app.get("/api/status/:id", async (req, res) => {
  try {
    const fal = await getFal();
    const id = req.params.id;
    const job = jobs.get(id);

    if (!job) {
      return res.status(404).json({
        error: "Video request not found. Please generate again."
      });
    }

    const status = await fal.queue.status(job.model, {
      requestId: id,
      logs: true
    });

    if (status.status === "COMPLETED") {
      const result = await fal.queue.result(job.model, {
        requestId: id
      });

      jobs.delete(id);

      return res.json({
        status: "COMPLETED",
        video: result.data.video,
        video_url: result.data.video?.url,
        result: result.data
      });
    }

    if (status.status === "FAILED") {
      jobs.delete(id);

      return res.json({
        status: "FAILED",
        error: "Video generation failed."
      });
    }

    return res.json({
      status: status.status,
      message: "Video is being generated."
    });

  } catch (error) {
    console.error("Status check error:", error);

    return res.status(500).json({
      error: error.message || "Unable to check video status."
    });
  }
});

app.listen(PORT, () => {
  console.log(`Kavin AI Video Studio running on port ${PORT}`);
});
