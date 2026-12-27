# Kavin AI Video Studio

Premium Dark mobile-friendly demo website.

## Run locally
1. Install Node.js.
2. Run `npm install`.
3. Run `npm start`.
4. Open http://localhost:3000

## Render deployment
- Create a NEW Web Service; do not overwrite the existing Kavin AI Photo Studio service.
- Build command: `npm install`
- Start command: `npm start`
- Add `FAL_KEY` later under Render > Environment. Do not put the secret in public/index.html or GitHub.

## Current status
This first version is a front-end demo. It includes Text to Video / Photo to Video UI, image preview, prompt, aspect ratio and duration selection. It does not call fal.ai or charge credits yet. The secure API integration is a separate next step.


## AI Song Maker
- The website includes Kavin AI Song Maker (AI lyrics + music + vocal).
- Set `FAL_KEY` in Render Environment; never put it in browser code or GitHub.
- Song generation uses `mureka/api/generate/lyrics` followed by `mureka/v9/generate/song`.
- Estimated provider cost per song: about $0.054 before taxes ($0.009 lyrics + $0.045 song with lyrics). Actual charges may vary.
- The browser asks for cost confirmation before submitting a paid request.
- A basic in-memory limit of 5 song requests per IP per hour is included. It resets when the server restarts and is not a substitute for production authentication, billing controls, or persistent rate limiting.
- Before opening this service publicly, add server-side Firebase ID-token verification and persistent per-user quotas.
