local Players = game:GetService("Players")
local UIS = game:GetService("UserInputService")
local HttpService = game:GetService("HttpService")
local GuiService = game:GetService("GuiService")
local CAS = game:GetService("ContextActionService")
local Workspace = game:GetService("Workspace")

local U = (getgenv and getgenv().LuaBrowser) or {}
local SERVER = (U.server or "https://lua-browser.vercel.app"):gsub("/+$", "")
local HOME_W = U.maxWidth or 960
local POLLERS = U.pollers or 2
local DIR = "browser"
local HID = DIR .. "/.nomedia"

local req = (syn and syn.request) or (http and http.request) or http_request or request
local gca = getcustomasset or getsynasset
if not (req and gca and writefile and makefolder) then
	warn("[LuaBrowser] executor lacks request/getcustomasset/writefile")
	return
end

if getgenv then
	local g = getgenv()
	if g.LuaBrowserStop then
		pcall(g.LuaBrowserStop)
	end
end

local lp = Players.LocalPlayer
local alive = true
local S = { token = nil, sid = nil, fb = nil, vw = 0, vh = 0, meta = nil }
local conns = {}
local gui

local function headerOf(res, name)
	local h = res and res.Headers
	if type(h) ~= "table" then
		return nil
	end
	name = name:lower()
	for k, v in pairs(h) do
		if tostring(k):lower() == name then
			return v
		end
	end
end

local function call(opts, tries)
	local delay = 0.3
	for _ = 1, tries or 4 do
		if not alive then
			return nil
		end
		local ok, res = pcall(req, opts)
		if ok and res then
			local sc = res.StatusCode
			if sc == 200 or sc == 304 or sc == 400 or sc == 401 or sc == 503 then
				return res
			end
			if sc == 429 then
				task.wait(math.clamp(tonumber(headerOf(res, "retry-after")) or 1, 0.5, 5))
			end
		end
		task.wait(delay)
		delay = math.min(delay * 2, 3)
	end
	return nil
end

local function jdec(s)
	local ok, r = pcall(HttpService.JSONDecode, HttpService, s)
	if ok then
		return r
	end
end

local B64 = {}
do
	local chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"
	for i = 1, #chars do
		B64[chars:byte(i)] = i - 1
	end
end
local unpk = table.unpack or unpack
local function b64dec(s)
	local fn = (crypt and crypt.base64 and (crypt.base64.decode or crypt.base64.decrypt)) or (crypt and crypt.base64decode) or base64_decode or base64decode or (base64 and base64.decode)
	if fn then
		local ok, r = pcall(fn, s)
		if ok and type(r) == "string" and #r > 0 then
			return r
		end
	end
	local out, buf, n, len, i = {}, {}, 0, #s, 1
	while i <= len do
		local a, b, c, d = s:byte(i, i + 3)
		local va, vb = B64[a], B64[b]
		if not (va and vb) then
			break
		end
		local vc = c and B64[c]
		local vd = d and B64[d]
		local x = va * 262144 + vb * 4096 + (vc or 0) * 64 + (vd or 0)
		n = n + 1
		buf[n] = math.floor(x / 65536) % 256
		if vc then
			n = n + 1
			buf[n] = math.floor(x / 256) % 256
		end
		if vd then
			n = n + 1
			buf[n] = x % 256
		end
		i = i + 4
		if n >= 3000 then
			out[#out + 1] = string.char(unpk(buf, 1, n))
			n = 0
		end
	end
	if n > 0 then
		out[#out + 1] = string.char(unpk(buf, 1, n))
	end
	return table.concat(out)
end

local PK
local aq = {}
local function ensureDirs()
	for _, p in ipairs({ DIR, HID }) do
		local ok, ex = pcall(isfolder, p)
		if not (ok and ex) then
			pcall(makefolder, p)
		end
	end
	pcall(writefile, HID .. "/.nomedia", "")
	local p = DIR .. "/.pk"
	local ok, ex = pcall(isfile, p)
	if ok and ex then
		local ok2, c = pcall(readfile, p)
		if ok2 and type(c) == "string" then
			c = c:gsub("%s", "")
			if #c >= 16 and #c <= 40 and not c:find("[^%w]") then
				PK = c
			end
		end
	end
	if not PK then
		PK = HttpService:GenerateGUID(false):gsub("%-", "")
		pcall(writefile, p, PK)
	end
end
ensureDirs()

local CFG = { audio = U.audio ~= false, volume = tonumber(U.volume) or 1 }
do
	local ok, c = pcall(readfile, DIR .. "/.cfg")
	if ok and type(c) == "string" then
		local d = jdec(c)
		if type(d) == "table" then
			if type(d.audio) == "boolean" and U.audio == nil then
				CFG.audio = d.audio
			end
			if tonumber(d.volume) and U.volume == nil then
				CFG.volume = math.clamp(tonumber(d.volume), 0, 2)
			end
		end
	end
end
local function saveCfg()
	pcall(writefile, DIR .. "/.cfg", HttpService:JSONEncode(CFG))
end

local function mk(class, props, parent)
	local o = Instance.new(class)
	for k, v in pairs(props) do
		o[k] = v
	end
	o.Parent = parent
	return o
end

local BG, BAR, BTN, TXT = Color3.fromRGB(14, 15, 19), Color3.fromRGB(26, 28, 35), Color3.fromRGB(42, 45, 56), Color3.fromRGB(220, 224, 232)

local parentGui = (gethui and gethui()) or game:GetService("CoreGui")
local okOld = parentGui:FindFirstChild("LuaBrowser")
if okOld then
	okOld:Destroy()
end
gui = mk("ScreenGui", { Name = "LuaBrowser", IgnoreGuiInset = true, ResetOnSpawn = false, DisplayOrder = 2147483000, ZIndexBehavior = Enum.ZIndexBehavior.Sibling }, parentGui)
local root = mk("Frame", { Size = UDim2.fromScale(1, 1), BackgroundColor3 = BG, BorderSizePixel = 0, Active = true }, gui)
local ACC, PILL, ICO, PANEL = Color3.fromRGB(138, 180, 248), Color3.fromRGB(60, 64, 67), Color3.fromRGB(232, 234, 237), Color3.fromRGB(41, 42, 45)
local BAR_H = 54
local HOME_URL = "https://www.google.com/"
local ICONV = "v1"
local iconLabels, iconAsset = {}, {}
local curUrl = ""

local function hostOf(u)
	local h = tostring(u or ""):match("^%a+://([^/?#]+)") or tostring(u or "")
	return (h:gsub("^www%.", ""))
end

local bar = mk("Frame", { Size = UDim2.new(1, 0, 0, BAR_H), BackgroundColor3 = BAR, BorderSizePixel = 0, ZIndex = 20 }, root)
mk("Frame", { Position = UDim2.new(0, 0, 1, -1), Size = UDim2.new(1, 0, 0, 1), BackgroundColor3 = PILL, BorderSizePixel = 0, ZIndex = 21 }, bar)

local function applyIcon(name)
	for _, l in ipairs(iconLabels[name] or {}) do
		if iconAsset[name] then
			l.Image = iconAsset[name]
			if l.Parent:IsA("TextButton") then
				l.Parent.Text = ""
			end
		end
	end
end
local function icon(name, parent, size, z)
	local l = mk("ImageLabel", { BackgroundTransparency = 1, AnchorPoint = Vector2.new(0.5, 0.5), Position = UDim2.fromScale(0.5, 0.5), Size = UDim2.fromOffset(size, size), ImageColor3 = ICO, ZIndex = z or 23 }, parent)
	iconLabels[name] = iconLabels[name] or {}
	table.insert(iconLabels[name], l)
	if iconAsset[name] then
		l.Image = iconAsset[name]
		if parent:IsA("TextButton") then
			parent.Text = ""
		end
	end
	return l
end
local function press(b)
	b.InputBegan:Connect(function(i)
		if i.UserInputType == Enum.UserInputType.MouseButton1 or i.UserInputType == Enum.UserInputType.Touch then
			b.BackgroundTransparency = 0.82
		end
	end)
	b.InputEnded:Connect(function()
		b.BackgroundTransparency = 1
	end)
end
local function circBtn(name, glyph, rightX, leftX, w)
	local b = mk("TextButton", {
		Text = glyph, TextColor3 = ICO, TextSize = 18, Font = Enum.Font.GothamBold, AutoButtonColor = false, BackgroundColor3 = ICO, BackgroundTransparency = 1, BorderSizePixel = 0,
		Size = UDim2.fromOffset(w, w), ZIndex = 22,
		Position = rightX and UDim2.new(1, -rightX - w, 0, (BAR_H - w) / 2) or UDim2.fromOffset(leftX, (BAR_H - w) / 2),
	}, bar)
	mk("UICorner", { CornerRadius = UDim.new(1, 0) }, b)
	icon(name, b, math.floor(w * 0.55))
	press(b)
	return b
end

local bHome = circBtn("home", "H", nil, 6, 40)
local pill = mk("Frame", { Position = UDim2.fromOffset(52, 7), Size = UDim2.new(1, -52 - 140, 0, 40), BackgroundColor3 = PILL, BorderSizePixel = 0, ZIndex = 22 }, bar)
mk("UICorner", { CornerRadius = UDim.new(1, 0) }, pill)
local tuneHolder = mk("Frame", { Position = UDim2.fromOffset(6, 6), Size = UDim2.fromOffset(28, 28), BackgroundTransparency = 1, ZIndex = 23 }, pill)
local MUTED = Color3.fromRGB(154, 160, 166)
local lockL = icon("lock", tuneHolder, 16)
lockL.ImageColor3 = MUTED
local srchL = icon("search", tuneHolder, 16)
srchL.ImageColor3 = MUTED
srchL.Visible = false
local urlBox = mk("TextBox", {
	Text = "", PlaceholderText = "Search or type URL", ClearTextOnFocus = false, TextColor3 = ICO, PlaceholderColor3 = Color3.fromRGB(154, 160, 166),
	TextSize = 15, Font = Enum.Font.Gotham, TextXAlignment = Enum.TextXAlignment.Left, BackgroundTransparency = 1, BorderSizePixel = 0,
	Position = UDim2.fromOffset(40, 0), Size = UDim2.new(1, -52, 1, 0), TextTruncate = Enum.TextTruncate.AtEnd, ZIndex = 23,
}, pill)
local function showUrl()
	local secure = curUrl:sub(1, 8) == "https://"
	lockL.Visible = secure
	srchL.Visible = not secure
	if not urlBox:IsFocused() then
		urlBox.Text = hostOf(curUrl)
	end
end
local bNew = circBtn("plus", "+", 94, nil, 40)
local bTabs = circBtn("tabs", "", 50, nil, 40)
local tabCount = mk("TextLabel", { BackgroundTransparency = 1, Size = UDim2.fromScale(1, 1), Text = "1", TextColor3 = ICO, TextSize = 12, Font = Enum.Font.GothamBold, ZIndex = 24 }, bTabs)
local bMenu = circBtn("dots", ":", 6, nil, 40)

local view = mk("ImageLabel", { Position = UDim2.fromOffset(0, BAR_H), Size = UDim2.new(1, 0, 1, -BAR_H), BackgroundColor3 = Color3.new(0, 0, 0), BorderSizePixel = 0, ScaleType = Enum.ScaleType.Stretch, Active = true, Image = "" }, root)
local status = mk("TextLabel", { Size = UDim2.fromScale(1, 1), BackgroundTransparency = 1, TextColor3 = TXT, TextSize = 18, Font = Enum.Font.Gotham, Text = "Connecting...", ZIndex = 5 }, view)
local typeBar = mk("TextBox", {
	Visible = false, Text = "", PlaceholderText = "Type here, press Enter to send", ClearTextOnFocus = false, TextColor3 = TXT, BackgroundColor3 = BAR, BorderSizePixel = 0,
	TextSize = 15, Font = Enum.Font.Gotham, Position = UDim2.new(0, 8, 1, -40), Size = UDim2.new(1, -16, 0, 32), ZIndex = 45,
}, root)

local scrim = mk("TextButton", { Text = "", AutoButtonColor = false, BackgroundTransparency = 1, Size = UDim2.fromScale(1, 1), Visible = false, ZIndex = 39 }, root)
local MENU_W = 236
local menu = mk("Frame", { Position = UDim2.new(1, -MENU_W - 8, 0, BAR_H + 4), Size = UDim2.fromOffset(MENU_W, 62 + 6 * 42 + 8), BackgroundColor3 = PANEL, BorderSizePixel = 0, Visible = false, ZIndex = 40 }, root)
mk("UICorner", { CornerRadius = UDim.new(0, 16) }, menu)
mk("UIStroke", { Color = Color3.fromRGB(80, 84, 88), Thickness = 1 }, menu)
local function menuIcon(i, name, glyph)
	local w = (MENU_W - 16) / 3
	local b = mk("TextButton", { Text = "", AutoButtonColor = false, BackgroundColor3 = ICO, BackgroundTransparency = 1, BorderSizePixel = 0, Position = UDim2.fromOffset(8 + (i - 1) * w, 6), Size = UDim2.fromOffset(w, 44), ZIndex = 41 }, menu)
	mk("UICorner", { CornerRadius = UDim.new(0, 12) }, b)
	local g = mk("TextButton", { Text = glyph, TextColor3 = ICO, TextSize = 16, Font = Enum.Font.GothamBold, BackgroundTransparency = 1, Size = UDim2.fromScale(1, 1), AutoButtonColor = false, ZIndex = 42, Active = false }, b)
	icon(name, g, 22, 43)
	press(b)
	return b
end
mk("Frame", { Position = UDim2.fromOffset(12, 56), Size = UDim2.new(1, -24, 0, 1), BackgroundColor3 = PILL, BorderSizePixel = 0, ZIndex = 41 }, menu)
local function menuRow(i, name, glyph, text)
	local b = mk("TextButton", { Text = "", AutoButtonColor = false, BackgroundColor3 = ICO, BackgroundTransparency = 1, BorderSizePixel = 0, Position = UDim2.fromOffset(4, 62 + (i - 1) * 42), Size = UDim2.new(1, -8, 0, 42), ZIndex = 41 }, menu)
	mk("UICorner", { CornerRadius = UDim.new(0, 10) }, b)
	local h = mk("Frame", { BackgroundTransparency = 1, Position = UDim2.fromOffset(6, 0), Size = UDim2.fromOffset(36, 42), ZIndex = 42 }, b)
	local g = mk("TextButton", { Text = glyph, TextColor3 = ICO, TextSize = 14, Font = Enum.Font.GothamBold, BackgroundTransparency = 1, Size = UDim2.fromScale(1, 1), AutoButtonColor = false, ZIndex = 42, Active = false }, h)
	icon(name, g, 20, 43)
	mk("TextLabel", { Text = text, TextColor3 = ICO, TextSize = 15, Font = Enum.Font.Gotham, TextXAlignment = Enum.TextXAlignment.Left, BackgroundTransparency = 1, Position = UDim2.fromOffset(48, 0), Size = UDim2.new(1, -52, 1, 0), ZIndex = 42 }, b)
	press(b)
	return b
end
local bBack = menuIcon(1, "back", "<")
local bFwd = menuIcon(2, "forward", ">")
local bReload = menuIcon(3, "reload", "R")
local bNew2 = menuRow(1, "plus", "+", "New tab")
local bTabs2 = menuRow(2, "tabs", "T", "Tabs")
local bHist = menuRow(3, "history", "H", "History")
local bSet = menuRow(4, "settings", "S", "Settings")
local bKb = menuRow(5, "keyboard", "K", "Keyboard")
local bClose = menuRow(6, "close", "X", "Close browser")

local function listPanel(title)
	local p = mk("Frame", { Position = UDim2.fromOffset(0, BAR_H), Size = UDim2.new(1, 0, 1, -BAR_H), BackgroundColor3 = Color3.fromRGB(32, 33, 36), BorderSizePixel = 0, Visible = false, ZIndex = 35, Active = true }, root)
	mk("TextLabel", { Text = title, TextColor3 = ICO, TextSize = 18, Font = Enum.Font.GothamBold, TextXAlignment = Enum.TextXAlignment.Left, BackgroundTransparency = 1, Position = UDim2.fromOffset(16, 8), Size = UDim2.new(1, -120, 0, 30), ZIndex = 36 }, p)
	local x = mk("TextButton", { Text = "x", TextColor3 = ICO, TextSize = 16, Font = Enum.Font.GothamBold, AutoButtonColor = false, BackgroundTransparency = 1, Position = UDim2.new(1, -46, 0, 3), Size = UDim2.fromOffset(40, 40), ZIndex = 37 }, p)
	icon("close", x, 18, 38)
	x.MouseButton1Click:Connect(function()
		p.Visible = false
	end)
	local sf = mk("ScrollingFrame", { Position = UDim2.fromOffset(0, 44), Size = UDim2.new(1, 0, 1, -44), BackgroundTransparency = 1, BorderSizePixel = 0, ScrollBarThickness = 4, CanvasSize = UDim2.new(), AutomaticCanvasSize = Enum.AutomaticSize.Y, ZIndex = 36 }, p)
	mk("UIListLayout", { Padding = UDim.new(0, 6), SortOrder = Enum.SortOrder.LayoutOrder, HorizontalAlignment = Enum.HorizontalAlignment.Center }, sf)
	mk("UIPadding", { PaddingTop = UDim.new(0, 2), PaddingBottom = UDim.new(0, 12) }, sf)
	return p, sf
end
local tabPanel, tabList = listPanel("Tabs")
local histPanel, histList = listPanel("History")
local setPanel, setList = listPanel("Settings")
local bClear = mk("TextButton", { Text = "Clear all", TextColor3 = ACC, TextSize = 14, Font = Enum.Font.GothamBold, BackgroundTransparency = 1, Position = UDim2.new(1, -150, 0, 8), Size = UDim2.fromOffset(96, 30), ZIndex = 37 }, histPanel)

local function hideAll()
	menu.Visible, scrim.Visible, tabPanel.Visible, histPanel.Visible = false, false, false, false
	setPanel.Visible = false
end

local queue, typeBuf, pendMove, pendWheel = {}, "", nil, nil
local function flushText()
	if #typeBuf > 0 then
		queue[#queue + 1] = { t = "s", s = typeBuf }
		typeBuf = ""
	end
end
local function push(e)
	flushText()
	if pendMove then
		queue[#queue + 1] = pendMove
		pendMove = nil
	end
	if pendWheel then
		queue[#queue + 1] = pendWheel
		pendWheel = nil
	end
	queue[#queue + 1] = e
	if #queue > 240 then
		table.remove(queue, 1)
	end
end

local function addWheel(x, y, dx, dy)
	if pendWheel then
		pendWheel.x, pendWheel.y = x, y
		pendWheel.dx = math.clamp(pendWheel.dx + dx, -3000, 3000)
		pendWheel.dy = math.clamp(pendWheel.dy + dy, -3000, 3000)
	else
		pendWheel = { t = "w", x = x, y = y, dx = math.clamp(dx, -3000, 3000), dy = math.clamp(dy, -3000, 3000) }
	end
end

local function norm(pos)
	local ap, as = view.AbsolutePosition, view.AbsoluteSize
	if as.X <= 0 or as.Y <= 0 then
		return nil
	end
	return math.clamp((pos.X - ap.X) / as.X, 0, 1), math.clamp((pos.Y - ap.Y) / as.Y, 0, 1)
end
local function ptr(input)
	if input.UserInputType == Enum.UserInputType.Touch then
		local ins = GuiService:GetGuiInset()
		return Vector2.new(input.Position.X + ins.X, input.Position.Y + ins.Y)
	end
	return UIS:GetMouseLocation()
end

local function streamSize()
	local as = view.AbsoluteSize
	local w, h = math.max(as.X, 320), math.max(as.Y, 240)
	local sc = math.min(1, HOME_W / w)
	return math.max(320, math.floor(w * sc / 2) * 2), math.max(240, math.floor(h * sc / 2) * 2)
end

local function setStatus(t)
	status.Visible = t ~= nil and t ~= ""
	status.Text = t or ""
end

local opening = false
local function openSession()
	if opening then
		return
	end
	opening = true
	local vw, vh = streamSize()
	local res = call({ Url = SERVER .. "/api/open", Method = "POST", Headers = { ["Content-Type"] = "application/json" }, Body = HttpService:JSONEncode({ uid = lp.UserId, vw = vw, vh = vh, pk = PK }) }, 5)
	opening = false
	if not res then
		setStatus("Cannot reach server. Retrying...")
		return false
	end
	local d = jdec(res.Body or "")
	if res.StatusCode == 503 then
		setStatus("Server is full, try again soon")
		return false
	end
	if not d or not d.ok then
		setStatus("Server busy (" .. tostring(res.StatusCode) .. ")")
		return false
	end
	S.token, S.sid, S.fb, S.vw, S.vh = d.token, d.sid, d.fb, vw, vh
	S.openedAt = os.clock()
	setStatus(d.bridge and "Starting browser..." or "Bridge is offline. Waiting...")
	return true
end

local gotFrame, slot = false, 0
local showFrame
do
	local RunService = game:GetService("RunService")
	local ContentProvider = game:GetService("ContentProvider")
	local layers = {}
	for i = 1, 3 do
		layers[i] = mk("ImageLabel", { Size = UDim2.fromScale(1, 1), BackgroundTransparency = 1, BorderSizePixel = 0, ScaleType = Enum.ScaleType.Stretch, Image = "", ZIndex = 1 }, view)
	end
	local front, prev = 1, 2
	local pending, loading, misses, trusted = nil, false, 0, true

	local function present(b64)
		local bytes = b64dec(b64)
		if #bytes < 100 then
			return
		end
		slot = slot + 1
		local path = HID .. "/f" .. slot .. ".jpg"
		if not pcall(writefile, path, bytes) then
			return
		end
		local ok, a = pcall(gca, path)
		if not (ok and a) then
			return
		end
		local back = 6 - front - prev
		local l = layers[back]
		l.ZIndex = 1
		l.Image = a
		task.spawn(pcall, ContentProvider.PreloadAsync, ContentProvider, { l })
		local t0 = os.clock()
		if trusted then
			while alive and not l.IsLoaded and os.clock() - t0 < 0.5 do
				RunService.RenderStepped:Wait()
			end
			if not l.IsLoaded then
				misses = misses + 1
				if misses >= 4 then
					trusted = false
				end
				return
			end
			misses = 0
			RunService.RenderStepped:Wait()
		else
			RunService.RenderStepped:Wait()
			RunService.RenderStepped:Wait()
			RunService.RenderStepped:Wait()
		end
		layers[front].ZIndex = 2
		layers[prev].ZIndex = 1
		l.ZIndex = 3
		prev, front = front, back
		gotFrame = true
		setStatus("")
		if slot > 8 and delfile then
			pcall(delfile, HID .. "/f" .. (slot - 8) .. ".jpg")
		end
	end

	showFrame = function(b64)
		pending = b64
		if loading then
			return
		end
		loading = true
		task.spawn(function()
			while alive and pending do
				local nextFrame = pending
				pending = nil
				pcall(present, nextFrame)
			end
			loading = false
		end)
	end
end

local lastN = -1
for w = 1, POLLERS do
	task.spawn(function()
		task.wait((w - 1) * 0.04)
		local etag, fails = nil, 0
		while alive do
			if not S.sid then
				task.wait(0.2)
			else
				local h = { ["X-Firebase-ETag"] = "true" }
				if etag then
					h["if-none-match"] = etag
				end
				local ok, res = pcall(req, { Url = S.fb .. "/lb/" .. S.sid .. "/f.json", Method = "GET", Headers = h })
				if ok and res then
					local sc = res.StatusCode
					if sc == 200 and res.Body and #res.Body > 8 then
						fails = 0
						etag = headerOf(res, "etag") or etag
						local d = jdec(res.Body)
						if type(d) == "table" and type(d.d) == "string" and type(d.n) == "number" and d.n > lastN then
							lastN = d.n
							showFrame(d.d)
						end
					elseif sc == 304 or sc == 200 then
						fails = 0
						task.wait(0.03)
					else
						fails = fails + 1
						task.wait(math.min(0.2 * 2 ^ fails, 3))
					end
				else
					fails = fails + 1
					task.wait(math.min(0.2 * 2 ^ fails, 3))
				end
			end
		end
	end)
end

local function card(parent, order, h, bg)
	local c = mk("Frame", { LayoutOrder = order, Size = UDim2.new(1, -20, 0, h), BackgroundColor3 = bg or Color3.fromRGB(48, 49, 52), BorderSizePixel = 0, ZIndex = 37 }, parent)
	mk("UICorner", { CornerRadius = UDim.new(0, 12) }, c)
	return c
end
local function label(parent, text, y, size, col, font)
	return mk("TextLabel", { Text = text, TextColor3 = col or ICO, TextSize = size, Font = font or Enum.Font.Gotham, TextXAlignment = Enum.TextXAlignment.Left, TextTruncate = Enum.TextTruncate.AtEnd, BackgroundTransparency = 1, Position = UDim2.fromOffset(52, y), Size = UDim2.new(1, -104, 0, size + 4), ZIndex = 38 }, parent)
end
local function clearKids(f)
	for _, c in ipairs(f:GetChildren()) do
		if c:IsA("Frame") then
			c:Destroy()
		end
	end
end
local function tabIcon(parent, name, glyph)
	local h = mk("TextButton", { Text = glyph, TextColor3 = ICO, TextSize = 14, Font = Enum.Font.GothamBold, BackgroundTransparency = 1, Position = UDim2.fromOffset(10, 14), Size = UDim2.fromOffset(28, 28), AutoButtonColor = false, ZIndex = 38, Active = false }, parent)
	icon(name, h, 22, 39)
end

local TweenService = game:GetService("TweenService")
local function switch(parent, on, cb)
	local state = on
	local b = mk("TextButton", { Text = "", AutoButtonColor = false, BackgroundColor3 = state and ACC or PILL, BorderSizePixel = 0, Position = UDim2.new(1, -62, 0.5, -13), Size = UDim2.fromOffset(46, 26), ZIndex = 39 }, parent)
	mk("UICorner", { CornerRadius = UDim.new(1, 0) }, b)
	local k = mk("Frame", { BackgroundColor3 = Color3.new(1, 1, 1), BorderSizePixel = 0, Size = UDim2.fromOffset(20, 20), Position = state and UDim2.fromOffset(23, 3) or UDim2.fromOffset(3, 3), ZIndex = 40 }, b)
	mk("UICorner", { CornerRadius = UDim.new(1, 0) }, k)
	b.MouseButton1Click:Connect(function()
		state = not state
		local info = TweenInfo.new(0.14, Enum.EasingStyle.Quad)
		TweenService:Create(k, info, { Position = state and UDim2.fromOffset(23, 3) or UDim2.fromOffset(3, 3) }):Play()
		TweenService:Create(b, info, { BackgroundColor3 = state and ACC or PILL }):Play()
		cb(state)
	end)
end
local function stepBtn(parent, text, x, cb)
	local b = mk("TextButton", { Text = text, TextColor3 = ICO, TextSize = 20, Font = Enum.Font.GothamBold, AutoButtonColor = false, BackgroundColor3 = PILL, BorderSizePixel = 0, Position = UDim2.new(1, x, 0.5, -16), Size = UDim2.fromOffset(32, 32), ZIndex = 39 }, parent)
	mk("UICorner", { CornerRadius = UDim.new(1, 0) }, b)
	b.MouseButton1Click:Connect(cb)
end
do
	local c1 = card(setList, 1, 60)
	tabIcon(c1, "volume", "V")
	label(c1, "Sound", 10, 15, ICO, Enum.Font.GothamBold)
	label(c1, "Play audio from the page", 32, 12, MUTED)
	switch(c1, CFG.audio, function(on)
		CFG.audio = on
		saveCfg()
		if not on then
			while #aq > 0 do
				local o = table.remove(aq, 1)
				o.s:Destroy()
				if delfile then
					pcall(delfile, o.p)
				end
			end
		end
	end)
	local c2 = card(setList, 2, 60)
	tabIcon(c2, "tune", "T")
	label(c2, "Volume", 10, 15, ICO, Enum.Font.GothamBold)
	label(c2, "Sound level", 32, 12, MUTED)
	local vt = mk("TextLabel", { Text = "", TextColor3 = ICO, TextSize = 14, Font = Enum.Font.GothamBold, BackgroundTransparency = 1, Position = UDim2.new(1, -100, 0.5, -10), Size = UDim2.fromOffset(52, 20), ZIndex = 39 }, c2)
	local function setVol(v)
		CFG.volume = math.clamp(math.floor(v * 10 + 0.5) / 10, 0, 2)
		vt.Text = math.floor(CFG.volume * 100 + 0.5) .. "%"
		saveCfg()
	end
	vt.Text = math.floor(CFG.volume * 100 + 0.5) .. "%"
	stepBtn(c2, "-", -136, function()
		setVol(CFG.volume - 0.1)
	end)
	stepBtn(c2, "+", -46, function()
		setVol(CFG.volume + 0.1)
	end)
	local c3 = card(setList, 3, 60)
	tabIcon(c3, "trash", "D")
	label(c3, "Clear history", 10, 15, ICO, Enum.Font.GothamBold)
	label(c3, "Remove the saved browsing history", 32, 12, MUTED)
	local hit = mk("TextButton", { Text = "", BackgroundTransparency = 1, Size = UDim2.fromScale(1, 1), ZIndex = 40 }, c3)
	hit.MouseButton1Click:Connect(function()
		push({ t = "hc" })
		clearKids(histList)
	end)
	local c4 = card(setList, 4, 60)
	tabIcon(c4, "lock", "P")
	label(c4, "Private profile", 10, 15, ICO, Enum.Font.GothamBold)
	label(c4, "Saved encrypted, only for you", 32, 12, MUTED)
end

local function renderTabs(m)
	clearKids(tabList)
	if not m or not m.tabs then
		return
	end
	tabCount.Text = tostring(#m.tabs)
	for i, t in ipairs(m.tabs) do
		local on = t.id == m.act
		local c = card(tabList, i, 56, on and Color3.fromRGB(52, 66, 94) or nil)
		if on then
			mk("UIStroke", { Color = ACC, Thickness = 1.5 }, c)
		end
		tabIcon(c, "globe", "G")
		label(c, (t.t ~= "" and t.t) or hostOf(t.u), 8, 15, ICO, Enum.Font.GothamBold)
		label(c, hostOf(t.u), 30, 12, Color3.fromRGB(154, 160, 166))
		local b = mk("TextButton", { Text = "", BackgroundTransparency = 1, Size = UDim2.new(1, -48, 1, 0), ZIndex = 39 }, c)
		local x = mk("TextButton", { Text = "x", TextColor3 = ICO, TextSize = 16, Font = Enum.Font.GothamBold, BackgroundTransparency = 1, Position = UDim2.new(1, -44, 0, 8), Size = UDim2.fromOffset(40, 40), ZIndex = 39 }, c)
		icon("close", x, 18, 40)
		b.MouseButton1Click:Connect(function()
			push({ t = "tab", a = "switch", id = t.id })
			hideAll()
		end)
		x.MouseButton1Click:Connect(function()
			push({ t = "tab", a = "close", id = t.id })
		end)
	end
end

local function renderHist(list)
	clearKids(histList)
	local n = #list
	for k = n, 1, -1 do
		local e = list[k]
		if type(e) == "table" and type(e.u) == "string" then
			local c = card(histList, n - k + 1, 52)
			tabIcon(c, "globe", "G")
			label(c, (e.t and e.t ~= "" and e.t) or hostOf(e.u), 7, 14, ICO, Enum.Font.GothamBold)
			label(c, e.u:gsub("^https?://", ""), 28, 12, Color3.fromRGB(154, 160, 166))
			local b = mk("TextButton", { Text = "", BackgroundTransparency = 1, Size = UDim2.fromScale(1, 1), ZIndex = 39 }, c)
			b.MouseButton1Click:Connect(function()
				push({ t = "nav", u = e.u })
				hideAll()
			end)
		end
	end
end
local function loadHist()
	task.spawn(function()
		if not S.sid then
			return
		end
		local res = call({ Url = S.fb .. "/lb/" .. S.sid .. "/hist.json", Method = "GET" }, 2)
		local d = res and res.Body and jdec(res.Body)
		renderHist(type(d) == "table" and d or {})
	end)
end

task.spawn(function()
	for _, n in ipairs({ "home", "plus", "tabs", "dots", "tune", "back", "forward", "reload", "close", "keyboard", "history", "globe", "trash", "settings", "volume", "mute", "lock", "search" }) do
		task.spawn(function()
			local p = HID .. "/ui_" .. ICONV .. "_" .. n .. ".png"
			local ok0, have = pcall(isfile, p)
			if not (ok0 and have) then
				local res = call({ Url = SERVER .. "/ui/" .. n .. ".b64?" .. ICONV, Method = "GET" }, 4)
				if not (res and res.StatusCode == 200 and res.Body and #res.Body > 60) then
					return
				end
				local bytes = b64dec(res.Body)
				if #bytes < 60 or not pcall(writefile, p, bytes) then
					return
				end
			end
			local ok, a = pcall(gca, p)
			if ok and a then
				iconAsset[n] = a
				applyIcon(n)
			end
		end)
	end
end)

local metaEtag, lastMetaTs, shownTabs = nil, 0, ""
task.spawn(function()
	local fails = 0
	while alive do
		if not S.sid then
			if not openSession() then
				fails = fails + 1
				task.wait(math.min(1 * 2 ^ fails, 15))
			else
				fails = 0
			end
		else
			local h = { ["X-Firebase-ETag"] = "true" }
			if metaEtag then
				h["if-none-match"] = metaEtag
			end
			local ok, res = pcall(req, { Url = S.fb .. "/lb/" .. S.sid .. "/meta.json", Method = "GET", Headers = h })
			if ok and res and res.StatusCode == 200 then
				metaEtag = headerOf(res, "etag") or metaEtag
				local m = jdec(res.Body or "")
				if type(m) == "table" then
					S.meta = m
					if m.st == "error" then
						local why = tostring(m.err)
						if why == "blocked" then
							setStatus("Too many actions. Try again in a few minutes.")
						elseif why == "full" then
							setStatus("Server is full, try again soon")
						else
							setStatus("Browser error: " .. why)
						end
					elseif m.tabs then
						if m.blk and m.blk > (m.ts or 0) then
							setStatus("Paused: too many actions")
						end
						local key = HttpService:JSONEncode(m.tabs) .. tostring(m.act)
						if key ~= shownTabs then
							shownTabs = key
							renderTabs(m)
							for _, t in ipairs(m.tabs) do
								if t.id == m.act then
									curUrl = t.u
									showUrl()
								end
							end
						end
					end
				end
			elseif S.openedAt and os.clock() - S.openedAt > 25 and not gotFrame then
				S.sid, S.token, metaEtag = nil, nil, nil
			end
			task.wait(0.4)
		end
	end
end)

task.spawn(function()
	local lastMove = 0
	while alive do
		task.wait(0.06)
		if pendWheel then
			queue[#queue + 1] = pendWheel
			pendWheel = nil
		end
		if pendMove and os.clock() - lastMove > 0.05 then
			queue[#queue + 1] = pendMove
			pendMove = nil
			lastMove = os.clock()
		end
		flushText()
		if #queue > 0 and S.token then
			local batch = {}
			for i = 1, math.min(#queue, 20) do
				batch[i] = table.remove(queue, 1)
			end
			local res = call({ Url = SERVER .. "/api/input", Method = "POST", Headers = { ["Content-Type"] = "application/json", ["x-t"] = S.token }, Body = HttpService:JSONEncode({ e = batch }) }, 2)
			if res and res.StatusCode == 401 then
				S.sid, S.token, metaEtag = nil, nil, nil
			end
		end
	end
end)

task.spawn(function()
	while alive do
		task.wait(5)
		if S.token then
			push({ t = "hb" })
		end
	end
end)

local kbOn = false
local SPECIAL = { Return = "Enter", KeypadEnter = "Enter", Backspace = "Backspace", Tab = "Tab", Delete = "Delete", Left = "ArrowLeft", Right = "ArrowRight", Up = "ArrowUp", Down = "ArrowDown", Home = "Home", End = "End", PageUp = "PageUp", PageDown = "PageDown" }
local SHIFT = { ["1"] = "!", ["2"] = "@", ["3"] = "#", ["4"] = "$", ["5"] = "%", ["6"] = "^", ["7"] = "&", ["8"] = "*", ["9"] = "(", ["0"] = ")", ["-"] = "_", ["="] = "+", ["["] = "{", ["]"] = "}", ["\\"] = "|", [";"] = ":", ["'"] = '"', [","] = "<", ["."] = ">", ["/"] = "?", ["`"] = "~" }
local function keyHandler(_, state, input)
	if state ~= Enum.UserInputState.Begin or not alive then
		return Enum.ContextActionResult.Pass
	end
	local name = input.KeyCode.Name
	local ctrl = UIS:IsKeyDown(Enum.KeyCode.LeftControl) or UIS:IsKeyDown(Enum.KeyCode.RightControl)
	if SPECIAL[name] then
		push({ t = "k", a = "press", k = SPECIAL[name] })
		return Enum.ContextActionResult.Sink
	end
	if name == "Space" then
		typeBuf = typeBuf .. " "
		return Enum.ContextActionResult.Sink
	end
	local ch = UIS:GetStringForKeyCode(input.KeyCode)
	if ch and #ch == 1 then
		if ctrl and ch:match("%w") then
			push({ t = "k", a = "press", k = "Control+" .. ch:lower() })
		else
			local shift = UIS:IsKeyDown(Enum.KeyCode.LeftShift) or UIS:IsKeyDown(Enum.KeyCode.RightShift)
			if shift then
				ch = SHIFT[ch] or ch:upper()
			end
			typeBuf = typeBuf .. ch
		end
		return Enum.ContextActionResult.Sink
	end
	return Enum.ContextActionResult.Pass
end
local keyCodes = {}
for _, kc in ipairs(Enum.KeyCode:GetEnumItems()) do
	local n = kc.Name
	if kc.Value > 0 and kc.Value < 320 and not n:find("Shift") and not n:find("Control") and not n:find("Alt") and not n:find("Meta") and not n:find("Gamepad") and not n:find("Button") and n ~= "Escape" and n ~= "Unknown" then
		keyCodes[#keyCodes + 1] = kc
	end
end
local function setKb(on)
	if on == kbOn then
		return
	end
	kbOn = on
	if on then
		pcall(CAS.BindActionAtPriority, CAS, "LuaBrowserKeys", keyHandler, false, Enum.ContextActionPriority.High.Value + 100, unpk(keyCodes))
	else
		pcall(CAS.UnbindAction, CAS, "LuaBrowserKeys")
	end
end

local touch = nil
local pressed = false
conns[#conns + 1] = view.InputBegan:Connect(function(input)
	local t = input.UserInputType
	setKb(true)
	if urlBox:IsFocused() then
		urlBox:ReleaseFocus()
	end
	local p = ptr(input)
	local x, y = norm(p)
	if not x then
		return
	end
	if t == Enum.UserInputType.MouseButton1 then
		pressed = true
		push({ t = "m", a = "down", x = x, y = y })
	elseif t == Enum.UserInputType.MouseButton2 then
		push({ t = "m", a = "right", x = x, y = y })
	elseif t == Enum.UserInputType.Touch then
		touch = { sx = p.X, sy = p.Y, lx = p.X, ly = p.Y, moved = false, input = input }
	end
end)
conns[#conns + 1] = view.InputChanged:Connect(function(input)
	local t = input.UserInputType
	if t == Enum.UserInputType.MouseMovement then
		local x, y = norm(UIS:GetMouseLocation())
		if x then
			pendMove = { t = "m", a = "move", x = x, y = y }
		end
	elseif t == Enum.UserInputType.MouseWheel then
		local x, y = norm(UIS:GetMouseLocation())
		if x then
			addWheel(x, y, 0, -input.Position.Z * 120)
		end
	end
end)
conns[#conns + 1] = UIS.InputChanged:Connect(function(input)
	if touch and touch.input == input then
		local p = ptr(input)
		if not touch.moved and (math.abs(p.X - touch.sx) + math.abs(p.Y - touch.sy)) > 10 then
			touch.moved = true
		end
		if touch.moved then
			local as = view.AbsoluteSize
			local x, y = norm(p)
			local k = S.vh / math.max(as.Y, 1)
			if x then
				addWheel(x, y, (touch.lx - p.X) * k, (touch.ly - p.Y) * k)
			end
		end
		touch.lx, touch.ly = p.X, p.Y
	end
end)
conns[#conns + 1] = view.InputEnded:Connect(function(input)
	local t = input.UserInputType
	if t == Enum.UserInputType.MouseButton1 and pressed then
		pressed = false
		local x, y = norm(UIS:GetMouseLocation())
		if x then
			push({ t = "m", a = "up", x = x, y = y })
		end
	end
end)
conns[#conns + 1] = UIS.InputEnded:Connect(function(input)
	if touch and touch.input == input then
		if not touch.moved then
			local x, y = norm(Vector2.new(touch.sx, touch.sy))
			if x then
				push({ t = "m", a = "click", x = x, y = y })
			end
		end
		touch = nil
	end
end)

local function normUrl(s)
	s = (s:gsub("^%s+", ""))
	s = (s:gsub("%s+$", ""))
	if s == "" then
		return nil
	end
	if s:match("^https?://") then
		return s
	end
	if s:find("%s") or not s:find("%.") then
		return "https://www.google.com/search?q=" .. HttpService:UrlEncode(s)
	end
	return "https://" .. s
end

urlBox.Focused:Connect(function()
	lockL.Visible, srchL.Visible = false, true
	setKb(false)
	urlBox.Text = curUrl
end)
urlBox.FocusLost:Connect(function(enter)
	if enter then
		local u = normUrl(urlBox.Text)
		if u then
			push({ t = "nav", u = u })
		end
	end
	task.defer(showUrl)
end)
bHome.MouseButton1Click:Connect(function()
	hideAll()
	push({ t = "nav", u = HOME_URL })
end)
bTabs.MouseButton1Click:Connect(function()
	local on = not tabPanel.Visible
	hideAll()
	tabPanel.Visible = on
	if on then
		renderTabs(S.meta)
	end
end)
bMenu.MouseButton1Click:Connect(function()
	local on = not menu.Visible
	hideAll()
	menu.Visible, scrim.Visible = on, on
end)
scrim.MouseButton1Click:Connect(hideAll)
bHist.MouseButton1Click:Connect(function()
	hideAll()
	histPanel.Visible = true
	loadHist()
end)
bTabs2.MouseButton1Click:Connect(function()
	hideAll()
	tabPanel.Visible = true
	renderTabs(S.meta)
end)
bSet.MouseButton1Click:Connect(function()
	hideAll()
	setPanel.Visible = true
end)
bClear.MouseButton1Click:Connect(function()
	push({ t = "hc" })
	clearKids(histList)
end)
bNew2.MouseButton1Click:Connect(function()
	hideAll()
	push({ t = "tab", a = "new" })
end)
bBack.MouseButton1Click:Connect(function()
	hideAll()
	push({ t = "nav", u = "back" })
end)
bFwd.MouseButton1Click:Connect(function()
	hideAll()
	push({ t = "nav", u = "fwd" })
end)
bReload.MouseButton1Click:Connect(function()
	hideAll()
	push({ t = "nav", u = "reload" })
end)
bNew.MouseButton1Click:Connect(function()
	push({ t = "tab", a = "new" })
end)
bKb.MouseButton1Click:Connect(function()
	hideAll()
	typeBar.Visible = not typeBar.Visible
	if typeBar.Visible then
		setKb(false)
		typeBar:CaptureFocus()
	end
end)
typeBar.FocusLost:Connect(function(enter)
	if enter and typeBar.Text ~= "" then
		push({ t = "s", s = typeBar.Text })
		push({ t = "k", a = "press", k = "Enter" })
		typeBar.Text = ""
	end
	typeBar.Visible = false
end)

local function cleanup()
	if not alive then
		return
	end
	alive = false
	setKb(false)
	for _, c in ipairs(conns) do
		pcall(function()
			c:Disconnect()
		end)
	end
	pcall(function()
		gui:Destroy()
	end)
	pcall(function()
		for i = math.max(1, slot - 6), slot do
			if delfile then
				pcall(delfile, HID .. "/f" .. i .. ".jpg")
			end
		end
	end)
end
bClose.MouseButton1Click:Connect(cleanup)
if getgenv then
	getgenv().LuaBrowserStop = cleanup
end

-- realtime audio: bridge -> Firebase (au) -> ogg chunks -> Sound queue
local SoundService = game:GetService("SoundService")
local function aEnqueue(n, b64)
	local bytes = b64dec(b64)
	if #bytes < 100 then
		return
	end
	local path = HID .. "/a" .. n .. ".ogg"
	if not pcall(writefile, path, bytes) then
		return
	end
	local ok, a = pcall(gca, path)
	if not (ok and a) then
		return
	end
	local snd = mk("Sound", { SoundId = a, Volume = CFG.volume }, gui)
	aq[#aq + 1] = { s = snd, p = path }
	while #aq > 4 do
		local o = table.remove(aq, 1)
		o.s:Destroy()
		if delfile then
			pcall(delfile, o.p)
		end
	end
end
task.spawn(function()
	local etag, last, cur = nil, -1, nil
	while alive do
		if not S.sid or not CFG.audio then
			task.wait(0.25)
		else
			if cur ~= S.sid then
				cur, last, etag = S.sid, -1, nil
			end
			local h = { ["X-Firebase-ETag"] = "true" }
			if etag then
				h["if-none-match"] = etag
			end
			local ok, res = pcall(req, { Url = S.fb .. "/lb/" .. S.sid .. "/au.json", Method = "GET", Headers = h })
			if ok and res and res.StatusCode == 200 and res.Body and #res.Body > 8 then
				etag = headerOf(res, "etag") or etag
				local d = jdec(res.Body)
				if type(d) == "table" and type(d.d) == "string" and type(d.n) == "number" and d.n > last then
					last = d.n
					aEnqueue(d.n, d.d)
				end
				task.wait(0.12)
			else
				task.wait(0.25)
			end
		end
	end
end)
task.spawn(function()
	while alive do
		local it = table.remove(aq, 1)
		if not it then
			task.wait(0.05)
		else
			local s = it.s
			local t0 = os.clock()
			while alive and not s.IsLoaded and os.clock() - t0 < 1.5 do
				task.wait()
			end
			if alive and CFG.audio and s.IsLoaded then
				s:Play()
				local stop = os.clock() + (s.TimeLength > 0 and s.TimeLength or 1) - 0.04
				while alive and os.clock() < stop and s.IsPlaying do
					task.wait()
				end
			end
			s:Destroy()
			if delfile then
				pcall(delfile, it.p)
			end
		end
	end
end)

local rsz = 0
view:GetPropertyChangedSignal("AbsoluteSize"):Connect(function()
	rsz = rsz + 1
	local my = rsz
	task.delay(1, function()
		if my == rsz and alive and S.token then
			local w, h = streamSize()
			if math.abs(w - S.vw) > 8 or math.abs(h - S.vh) > 8 then
				S.vw, S.vh = w, h
				push({ t = "vp", w = w, h = h })
			end
		end
	end)
end)
