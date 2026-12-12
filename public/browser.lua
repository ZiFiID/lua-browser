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

local function ensureDirs()
	for _, p in ipairs({ DIR, HID }) do
		local ok, ex = pcall(isfolder, p)
		if not (ok and ex) then
			pcall(makefolder, p)
		end
	end
	pcall(writefile, HID .. "/.nomedia", "")
end
ensureDirs()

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
local bar = mk("Frame", { Size = UDim2.new(1, 0, 0, 34), BackgroundColor3 = BAR, BorderSizePixel = 0 }, root)
local tabsBar = mk("Frame", { Position = UDim2.fromOffset(0, 34), Size = UDim2.new(1, 0, 0, 24), BackgroundColor3 = BG, BorderSizePixel = 0 }, root)
mk("UIListLayout", { FillDirection = Enum.FillDirection.Horizontal, Padding = UDim.new(0, 3), SortOrder = Enum.SortOrder.LayoutOrder }, tabsBar)
mk("UIPadding", { PaddingLeft = UDim.new(0, 4), PaddingTop = UDim.new(0, 2) }, tabsBar)

local function button(text, x, w, rightAligned)
	return mk("TextButton", {
		Text = text, TextColor3 = TXT, TextSize = 14, Font = Enum.Font.GothamBold, BackgroundColor3 = BTN, BorderSizePixel = 0, AutoButtonColor = true,
		Size = UDim2.fromOffset(w, 26),
		Position = rightAligned and UDim2.new(1, -x - w, 0, 4) or UDim2.fromOffset(x, 4),
	}, bar)
end
local bBack, bFwd, bReload = button("<", 4, 30), button(">", 36, 30), button("R", 68, 30)
local bClose, bKb, bNew = button("X", 4, 30, true), button("Kb", 36, 30, true), button("+", 68, 30, true)
local urlBox = mk("TextBox", {
	Text = "", PlaceholderText = "Search or enter address", ClearTextOnFocus = false, TextColor3 = TXT, PlaceholderColor3 = Color3.fromRGB(120, 124, 136),
	TextSize = 14, Font = Enum.Font.Gotham, TextXAlignment = Enum.TextXAlignment.Left, BackgroundColor3 = BG, BorderSizePixel = 0,
	Position = UDim2.fromOffset(104, 4), Size = UDim2.new(1, -104 - 106, 0, 26), TextTruncate = Enum.TextTruncate.AtEnd,
}, bar)
mk("UIPadding", { PaddingLeft = UDim.new(0, 8) }, urlBox)

local view = mk("ImageLabel", { Position = UDim2.fromOffset(0, 58), Size = UDim2.new(1, 0, 1, -58), BackgroundColor3 = Color3.new(0, 0, 0), BorderSizePixel = 0, ScaleType = Enum.ScaleType.Stretch, Active = true, Image = "" }, root)
local status = mk("TextLabel", { Size = UDim2.fromScale(1, 1), BackgroundTransparency = 1, TextColor3 = TXT, TextSize = 18, Font = Enum.Font.Gotham, Text = "Connecting...", ZIndex = 5 }, view)
local typeBar = mk("TextBox", {
	Visible = false, Text = "", PlaceholderText = "Type here, press Enter to send", ClearTextOnFocus = false, TextColor3 = TXT, BackgroundColor3 = BAR, BorderSizePixel = 0,
	TextSize = 15, Font = Enum.Font.Gotham, Position = UDim2.new(0, 8, 1, -40), Size = UDim2.new(1, -16, 0, 32), ZIndex = 10,
}, root)

local queue, typeBuf, pendMove = {}, "", nil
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
	queue[#queue + 1] = e
	if #queue > 240 then
		table.remove(queue, 1)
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
	local res = call({ Url = SERVER .. "/api/open", Method = "POST", Headers = { ["Content-Type"] = "application/json" }, Body = HttpService:JSONEncode({ uid = lp.UserId, vw = vw, vh = vh }) }, 5)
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

local slot = 0
local function showFrame(b64)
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
	if ok and a then
		view.Image = a
		setStatus("")
	end
	if slot > 6 and delfile then
		pcall(delfile, HID .. "/f" .. (slot - 6) .. ".jpg")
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

local function renderTabs(m)
	for _, c in ipairs(tabsBar:GetChildren()) do
		if c:IsA("Frame") then
			c:Destroy()
		end
	end
	if not m or not m.tabs then
		return
	end
	for i, t in ipairs(m.tabs) do
		local on = t.id == m.act
		local chip = mk("Frame", { LayoutOrder = i, Size = UDim2.fromOffset(150, 22), BackgroundColor3 = on and BTN or BAR, BorderSizePixel = 0 }, tabsBar)
		local label = (t.t ~= "" and t.t) or t.u:gsub("^https?://", "")
		local b = mk("TextButton", { Size = UDim2.new(1, -22, 1, 0), BackgroundTransparency = 1, Text = label, TextColor3 = TXT, TextSize = 12, Font = Enum.Font.Gotham, TextTruncate = Enum.TextTruncate.AtEnd, TextXAlignment = Enum.TextXAlignment.Left }, chip)
		mk("UIPadding", { PaddingLeft = UDim.new(0, 6) }, b)
		local x = mk("TextButton", { Position = UDim2.new(1, -20, 0, 0), Size = UDim2.fromOffset(20, 22), BackgroundTransparency = 1, Text = "x", TextColor3 = TXT, TextSize = 12, Font = Enum.Font.GothamBold }, chip)
		b.MouseButton1Click:Connect(function()
			push({ t = "tab", a = "switch", id = t.id })
		end)
		x.MouseButton1Click:Connect(function()
			push({ t = "tab", a = "close", id = t.id })
		end)
	end
end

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
						setStatus("Browser error: " .. tostring(m.err))
					elseif m.tabs then
						local key = HttpService:JSONEncode(m.tabs) .. tostring(m.act)
						if key ~= shownTabs then
							shownTabs = key
							renderTabs(m)
							for _, t in ipairs(m.tabs) do
								if t.id == m.act and not urlBox:IsFocused() then
									urlBox.Text = t.u
								end
							end
						end
					end
				end
			elseif S.openedAt and os.clock() - S.openedAt > 25 and view.Image == "" then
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
			push({ t = "w", x = x, y = y, dx = 0, dy = -input.Position.Z * 120 })
		end
	elseif t == Enum.UserInputType.Touch and touch and touch.input == input then
		local p = ptr(input)
		if not touch.moved and (math.abs(p.X - touch.sx) + math.abs(p.Y - touch.sy)) > 10 then
			touch.moved = true
		end
		if touch.moved then
			local as = view.AbsoluteSize
			local x, y = norm(p)
			local k = S.vh / math.max(as.Y, 1)
			if x then
				push({ t = "w", x = x, y = y, dx = (touch.lx - p.X) * k, dy = (touch.ly - p.Y) * k })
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
	elseif t == Enum.UserInputType.Touch and touch and touch.input == input then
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
	setKb(false)
end)
urlBox.FocusLost:Connect(function(enter)
	if enter then
		local u = normUrl(urlBox.Text)
		if u then
			push({ t = "nav", u = u })
		end
	end
end)
bBack.MouseButton1Click:Connect(function()
	push({ t = "nav", u = "back" })
end)
bFwd.MouseButton1Click:Connect(function()
	push({ t = "nav", u = "fwd" })
end)
bReload.MouseButton1Click:Connect(function()
	push({ t = "nav", u = "reload" })
end)
bNew.MouseButton1Click:Connect(function()
	push({ t = "tab", a = "new" })
end)
bKb.MouseButton1Click:Connect(function()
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
local AUDIO_ON = U.audio ~= false
local VOL = U.volume or 1
local aq = {}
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
	local snd = mk("Sound", { SoundId = a, Volume = VOL }, gui)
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
	while alive and AUDIO_ON do
		if not S.sid then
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
	while alive and AUDIO_ON do
		local it = table.remove(aq, 1)
		if not it then
			task.wait(0.05)
		else
			local s = it.s
			local t0 = os.clock()
			while alive and not s.IsLoaded and os.clock() - t0 < 1.5 do
				task.wait()
			end
			if alive and s.IsLoaded then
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
