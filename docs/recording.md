# Recording the demo (OBS Studio)

Target: 60 to 90 seconds, Claude Desktop or Claude Code, 2 or 3 questions from `demo-script.md`, showing the tool calls and the SQL. Caption burned in: "Demo on sample data (Pagila)".

1. Install OBS Studio (https://obsproject.com). Settings, Video: base and output 1920x1080, 30 fps. Settings, Output: recording format MP4, hardware encoder if available, quality "High".
2. Scene `labs-mcp`: one Window Capture source on the Claude Desktop (or terminal) window; one Text source with the caption, bottom left, 28 px, 80% opacity.
3. Close notifications, use a clean profile with no other MCP servers, set the window to 1600x900, zoom the chat text to 110%.
4. Start Recording, ask the questions, wait for each answer to finish, Stop Recording.
5. Trim and encode:

```bash
ffmpeg -ss <start> -to <end> -i in.mp4 -vf scale=1280:-2 -c:v libx264 -crf 28 -preset slow -an mcp-demo-v1.mp4
ffmpeg -i mcp-demo-v1.mp4 -c:v libvpx-vp9 -crf 38 -b:v 0 -an mcp-demo-v1.webm
ffmpeg -ss 3 -i mcp-demo-v1.mp4 -frames:v 1 -q:v 3 mcp-demo-poster-v1.jpg
```

Raise `-crf` until each video is under 5 MB. The website files go in `public/assets/visuals/labs-mcp-server/`.
