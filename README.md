# lua-browser

In-game browser for Roblox executors.

- `api/` + `vercel.json`: control plane on Vercel (token issue, input relay, rate limits, bridge long-poll).
- `bridge/`: Windows bridge (exe) that drives Chrome through Browserless/CDP, screencasts frames to Firebase RTDB and applies input.
- `public/browser.lua`: the Roblox client.

Load in executor:

```lua
loadstring(game:HttpGet("https://lua-browser.vercel.app/browser.lua"))()
```

Bridge config (`config.json` next to the exe, never commit it):

```json
{ "server": "https://lua-browser.vercel.app", "bridgeKey": "...", "browserlessWs": "wss://...?token=..." }
```

If `browserlessWs` is empty the bridge launches a local Chrome/Edge instead.

Downloads are denied. Private/internal URLs are blocked.
