
const express = require("express");
const multer = require("multer");
const path = require("path");
const fs = require("fs");
const crypto = require("crypto");
const { File } = require("node:buffer");
const { execFile } = require("child_process");
const { promisify } = require("util");

const app = express();
const PORT = process.env.PORT || 3000;
const runFile = promisify(execFile);
const ffmpegPath = require("ffmpeg-static");

const outputDir = path.join(__dirname, "generated");
fs.mkdirSync(outputDir, { recursive: true });

app.use(express.json());
app.use("/generated", express.static(outputDir));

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
    throw new Error("FAL_KEY is not configured in Render.");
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

function wait(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function downloadVideo(url, destination) {
  const response = await fetch(url);

  if (!response.ok) {
    throw new Error("Unable to download generated video.");
  }

  const buffer = Buffer.from(await response.arrayBuffer());
  fs.writeFileSync(destination, buffer);
}

async function generateClip(fal, model, input) {
  const submitted = await fal.queue.submit(model, { input });
  const requestId = submitted.request_id;

  for (let attempt = 0; attempt < 360; attempt++) {
    const status = await fal.queue.status(model, {
      requestId,
      logs: false
    });

    if (status.status === "COMPLETED") {
      const result = await fal.queue.result(model, {
        requestId
      });

      if (!result.data.video?.url) {
        throw new Error("Video URL was not returned.");
      }

      return result.data.video.url;
    }

    if (status.status === "FAILED") {
      throw new Error("Video clip generation failed.");
    }

    await wait(5000);
  }

  throw new Error("Video generation timed out.");
}

async function processJob(jobId, prompt, duration, resolution, aspectRatio, files) {
  const job = jobs.get(jobId);

  try {
    const fal = await getFal();

    const textModel =
      "bytedance/seedance-2.5/flash/text-to-video";

    const imageModel =
      "bytedance/seedance-2.5/flash/image-to-video";

    const clipDurations =
      duration === 10 ? [10] : Array(duration / 30).fill(30);

    let imageUrl = null;
    let endImageUrl = null;

    if (duration === 10 && files.image1?.[0]) {
      const image = files.image1[0];

      imageUrl = await fal.storage.upload(
        new File([image.buffer], image.originalname, {
          type: image.mimetype
        })
      );
    }

    if (duration === 10 && files.image2?.[0]) {
      const image = files.image2[0];

      endImageUrl = await fal.storage.upload(
        new File([image.buffer], image.originalname, {
          type: image.mimetype
        })
      );
    }

    const clipPaths = [];

    for (let i = 0; i < clipDurations.length; i++) {
      job.progress = Math.round(
        (i / clipDurations.length) * 90
      );

      job.message =
        `Generating clip ${i + 1} of ${clipDurations.length}`;

      let model = textModel;

      const input = {
        prompt,
        duration: String(clipDurations[i]),
        resolution,
        aspect_ratio: aspectRatio,
        generate_audio: true
      };

      if (duration === 10 && imageUrl) {
        model = imageModel;
        input.image_url = imageUrl;

        if (endImageUrl) {
          input.end_image_url = endImageUrl;
        }
      }

      const videoUrl = await generateClip(fal, model, input);

      const clipPath = path.join(
        outputDir,
        `${jobId}-clip-${i}.mp4`
      );

      await downloadVideo(videoUrl, clipPath);
      clipPaths.push(clipPath);
    }

    job.message = "Joining video clips...";
    job.progress = 95;

    if (!ffmpegPath) {
      throw new Error("FFmpeg is not available.");
    }

    const listPath = path.join(outputDir, `${jobId}-list.txt`);
    const outputPath = path.join(outputDir, `${jobId}.mp4`);

    const listContent = clipPaths
      .map(file => `file '${file.replace(/'/g, "'\\''")}'`)
      .join("\n");

    fs.writeFileSync(listPath, listContent);

    await runFile(ffmpegPath, [
      "-y",
      "-f", "concat",
      "-safe", "0",
      "-i", listPath,
      "-c:v", "libx264",
      "-preset", "veryfast",
      "-crf", "23",
      "-c:a", "aac",
      "-b:a", "128k",
      "-movflags", "+faststart",
      outputPath
    ]);

    for (const file of [...clipPaths, listPath]) {
      if (fs.existsSync(file)) {
        fs.unlinkSync(file);
      }
    }

    job.status = "COMPLETED";
    job.progress = 100;
    job.message = "Your video is ready.";
    job.video_url = `/generated/${jobId}.mp4`;

  } catch (error) {
    console.error("Video job error:", error);

    job.status = "FAILED";
    job.message = error.message || "Video generation failed.";
  }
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
      const prompt = String(req.body.prompt || "").trim();
      const duration = Number(req.body.duration || 10);
      const resolution = String(req.body.resolution || "720p");
      const aspectRatio = String(req.body.aspect_ratio || "9:16");

      if (!prompt) {
        return res.status(400).json({
          error: "Please enter a video prompt."
        });
      }

      if (![10, 60, 180].includes(duration)) {
        return res.status(400).json({
          error: "Choose 10, 60 or 180 seconds."
        });
      }

      if (!["480p", "720p"].includes(resolution)) {
        return res.status(400).json({
          error: "Invalid resolution."
        });
      }

      if (!["9:16", "16:9", "1:1", "4:3", "3:4", "21:9", "auto"].includes(aspectRatio)) {
        return res.status(400).json({
          error: "Invalid aspect ratio."
        });
      }

      // Explicit confirmation is required before any paid API request.
      if (req.body.confirm_cost !== "YES") {
        return res.status(402).json({
          error: "Cost confirmation required. No video was generated."
        });
      }

      if (!process.env.FAL_KEY) {
        return res.status(500).json({
          error: "FAL_KEY is not configured in Render."
        });
      }

      const jobId = crypto.randomUUID();

      jobs.set(jobId, {
        status: "PROCESSING",
        progress: 0,
        message: "Starting video generation...",
        video_url: null
      });

      res.json({
        success: true,
        id: jobId,
        message: "Video generation started."
      });

      processJob(
        jobId,
        prompt,
        duration,
        resolution,
        aspectRatio,
        req.files || {}
      );

    } catch (error) {
      console.error("Generate error:", error);

      res.status(500).json({
        error: error.message || "Video generation failed."
      });
    }
  }
);

app.get("/api/status/:id", (req, res) => {
  const job = jobs.get(req.params.id);

  if (!job) {
    return res.status(404).json({
      error: "Video job not found."
    });
  }

  res.json({
    status: job.status,
    progress: job.progress,
    message: job.message,
    video_url: job.video_url,
    video: job.video_url ? { url: job.video_url } : null
  });
});


// Kavin AI Song Maker (Mureka via fal.ai)
const songJobs = new Map();
const songRequestTimes = new Map();
function songRateLimited(ip) {
  const now = Date.now();
  const recent = (songRequestTimes.get(ip) || []).filter(t => now - t < 60 * 60 * 1000);
  if (recent.length >= 5) {
    songRequestTimes.set(ip, recent);
    return true;
  }
  recent.push(now);
  songRequestTimes.set(ip, recent);
  return false;
}
const LYRICS_MODEL = "mureka/api/generate/lyrics";
const SONG_MODEL = "mureka/v9/generate/song";

async function waitForFalResult(fal, model, requestId, maxAttempts = 240) {
  for (let i = 0; i < maxAttempts; i++) {
    const status = await fal.queue.status(model, { requestId, logs: false });
    if (status.status === "COMPLETED") {
      const result = await fal.queue.result(model, { requestId });
      return result.data;
    }
    if (status.status === "FAILED") {
      throw new Error("AI provider reported that generation failed.");
    }
    await wait(5000);
  }
  throw new Error("AI generation timed out.");
}

async function processSongJob(jobId, theme, language, gender, style) {
  const job = songJobs.get(jobId);
  try {
    const fal = await getFal();
    job.message = "Writing your song lyrics...";
    const lyricSubmit = await fal.queue.submit(LYRICS_MODEL, {
      input: {
        prompt: `Write original ${language} song lyrics. Theme: ${theme}. Include a suitable title and clear verse/chorus structure.`
      }
    });
    const lyricData = await waitForFalResult(fal, LYRICS_MODEL, lyricSubmit.request_id);
    const lyrics = String(lyricData.lyrics || "").trim();
    const title = String(lyricData.title || "Kavin AI Song").trim();
    if (!lyrics) throw new Error("AI lyrics were not returned.");

    job.title = title;
    job.lyrics = lyrics;
    job.message = "Lyrics ready. Creating music and vocals...";

    const songSubmit = await fal.queue.submit(SONG_MODEL, {
      input: {
        lyrics: lyrics.slice(0, 5000),
        prompt: `${language} song. ${style}. Clear natural ${language} pronunciation.`,
        gender,
        num_outputs: 1,
        output_format: "mp3",
        enable_safety_checker: true
      }
    });
    const songData = await waitForFalResult(fal, SONG_MODEL, songSubmit.request_id);
    const audioUrl = songData.audio?.url || songData.songs?.[0]?.audio?.url;
    if (!audioUrl) throw new Error("Audio URL was not returned by the music service.");

    job.status = "COMPLETED";
    job.message = "Your song is ready.";
    job.audio_url = audioUrl;
    job.song_id = songData.song_id || songData.songs?.[0]?.song_id || null;
  } catch (error) {
    console.error("Song generation error:", error);
    job.status = "FAILED";
    job.message = error.message || "Song generation failed.";
  }
}

app.post("/api/song/generate", async (req, res) => {
  try {
    const clientIp = String(req.headers["x-forwarded-for"] || req.socket.remoteAddress || "unknown").split(",")[0].trim();
    if (songRateLimited(clientIp)) {
      return res.status(429).json({ error: "Song limit reached for this network. Please try again in an hour." });
    }
    const theme = String(req.body.theme || "").trim();
    const language = String(req.body.language || "Tamil");
    const gender = String(req.body.gender || "female");
    const style = String(req.body.style || "Tamil melody");
    if (!theme) return res.status(400).json({ error: "Please enter a song idea." });
    if (theme.length > 1500) return res.status(400).json({ error: "Song idea must be 1,500 characters or less." });
    if (!["Tamil", "English", "Tamil and English"].includes(language)) {
      return res.status(400).json({ error: "Unsupported language." });
    }
    if (!["male", "female"].includes(gender)) {
      return res.status(400).json({ error: "Choose male or female voice." });
    }
    if (req.body.confirm_cost !== "YES") {
      return res.status(402).json({ error: "Cost confirmation required. No song was generated." });
    }
    if (!process.env.FAL_KEY) {
      return res.status(500).json({ error: "FAL_KEY is not configured in Render." });
    }
    const id = crypto.randomUUID();
    songJobs.set(id, {
      status: "PROCESSING",
      message: "Starting song generation...",
      title: null,
      lyrics: null,
      audio_url: null,
      song_id: null
    });
    res.json({ success: true, id, message: "Song generation started." });
    processSongJob(id, theme, language, gender, style);
  } catch (error) {
    console.error("Song submit error:", error);
    res.status(500).json({ error: error.message || "Could not start song generation." });
  }
});

app.get("/api/song/status/:id", (req, res) => {
  const job = songJobs.get(req.params.id);
  if (!job) return res.status(404).json({ error: "Song job not found." });
  res.json({
    status: job.status,
    message: job.message,
    title: job.title,
    lyrics: job.lyrics,
    audio_url: job.audio_url,
    song_id: job.song_id
  });
});

app.listen(PORT, () => {
  console.log(`Kavin AI Video Studio running on port ${PORT}`);
});
