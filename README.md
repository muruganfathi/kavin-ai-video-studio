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
