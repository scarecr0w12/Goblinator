local compile, globals, safeCall = load, _G, pcall
local functionLocation = ...
local inlineLocations = setmetatable({}, { __mode = "k" })
local loading, firstLoadError = true, nil
local records, objects, log = {}, {}, {}
local drawOrder = 0
local methods, api, addons = {}, {}, {}
local supported = {
    dropdownbutton = "Button", eventframe = "Frame", cooldown = "Cooldown", gametooltip = "GameTooltip", frame = "Frame", button = "Button", checkbutton = "CheckButton", editbox = "EditBox",
    slider = "Slider", statusbar = "StatusBar", scrollframe = "ScrollFrame", fontstring = "FontString",
    texture = "Texture", scrollingmessageframe = "ScrollingMessageFrame", messageframe = "ScrollingMessageFrame",
}
local points = {
    TOPLEFT = { 0, 1 }, TOP = { .5, 1 }, TOPRIGHT = { 1, 1 },
    LEFT = { 0, .5 }, CENTER = { .5, .5 }, RIGHT = { 1, .5 },
    BOTTOMLEFT = { 0, 0 }, BOTTOM = { .5, 0 }, BOTTOMRIGHT = { 1, 0 },
}

local function text(value, limit)
    return tostring(value == nil and "" or value):sub(1, limit or 400)
end

function print(...)
    local parts = {}
    for index = 1, math.min(select("#", ...), 12) do
        parts[index] = text(select(index, ...), 120)
    end
    if #log == 12 then table.remove(log, 1) end
    log[#log + 1] = table.concat(parts, " ")
end

local function bounded(value, fallback)
    value = tonumber(value)
    if not value or value ~= value then return fallback end
    return math.max(-10000, math.min(10000, value))
end

local function script(self, event, ...)
    local data = records[self]
    local handler = data.scripts[event]
    if handler then handler(self, ...) end
    local hooks = data.hooks[event]
    if hooks then
        local count = #hooks
        for index = 1, count do hooks[index](self, ...) end
    end
end

local function visible(self)
    local current = records[self]
    while current do
        if not current.shown then return false end
        current = records[current.parent]
    end
    return true
end

local function create(kind, name, parent, template)
    if #objects >= 8000 then error("Lua preview supports up to 8,000 widgets", 2) end
    local widget = setmetatable({}, { __index = methods })
    if type(parent) == "string" then parent = globals[parent] end
    drawOrder = drawOrder + 1
    local data = {
        id = #objects + 1, kind = kind, parent = records[parent] and parent or UIParent,
        drawOrder = drawOrder,
        name = name and text(name), template = template and text(template, 100),
        children = {}, anchors = {}, shown = true, enabled = true, text = "", checked = false,
        level = records[parent] and (records[parent].level or 0) + 1 or 0,
        min = 0, max = 100, value = 0, step = 1, scripts = {}, hooks = {}, events = {},
    }
    if data.parent then table.insert(records[data.parent].children, widget) end
    records[widget] = data
    objects[data.id] = widget
    if data.name and data.name:match("^[%a_][%w_]*$") then globals[data.name] = widget end
    return widget
end

UIParent = create("Frame")
records[UIParent].shown = true
records[UIParent].width, records[UIParent].height = 1024, 768
function CreateFrame(kind, name, parent, template)
    local widgetType = supported[text(kind):lower()]
    if not widgetType then error("Lua preview does not implement widget type " .. text(kind, 80), 2) end
    local widget = create(widgetType, name, parent, template)
    if text(kind):lower() == "dropdownbutton" then widget:SetupMenu(function() end) end
    if widgetType == "GameTooltip" then
        records[widget].shown = false
        records[widget].lines = {}
    end
    if type(template) == "string" and template:find("BasicFrameTemplate", 1, true) then
        widget.TitleText = methods.CreateFontString(widget)
        records[widget.TitleText].title = true
        widget.TitleText:SetPoint("TOP", 0, -6)
    elseif template == "ResizeLayoutFrame" then
        widget.SetFixedWidth = methods.SetWidth
        widget.Layout = function(self) if self.ScrollBox then self.ScrollBox:SetScrollChild(self) end end
    elseif template == "OptionsSliderTemplate" then
        widget:SetThumbTexture(widget:CreateTexture(nil, "OVERLAY"))
    elseif template == "MinimalScrollBar" then
        widget:SetWidth(12)
    elseif template == "SearchBoxTemplate" then
        widget.Instructions = widget:CreateFontString()
        widget.Instructions:SetPoint("LEFT", 4, 0)
        widget:SetScript("OnTextChanged", function(self) self.Instructions:SetShown(self:GetText() == "") end)
    elseif template == "PortraitFrameTemplate" then
        widget.TitleText = widget:CreateFontString()
        records[widget.TitleText].title = true
        widget.TitleText:SetPoint("TOP", 0, -6)
        widget.SetTitle = function(self, title) self.TitleText:SetText(title) end
        widget.CloseButton = CreateFrame("Button", nil, widget, "UIPanelCloseButton")
        widget.CloseButton:SetPoint("TOPRIGHT")
        widget.Bg = widget:CreateTexture(nil, "BACKGROUND")
        widget.Bg:SetAllPoints(widget)
        widget.PortraitContainer = { portrait = widget:CreateTexture(nil, "ARTWORK") }
        widget.PortraitContainer.portrait:SetSize(48,48)
        widget.PortraitContainer.portrait:SetPoint("TOPLEFT")
        widget.SetPortraitTextureRaw = function(self, path) self.PortraitContainer.portrait:SetTexture(path) end
    elseif widgetType == "ScrollFrame" and (template == "ScrollFrameTemplate" or template == "UIPanelScrollFrameTemplate") then
        widget.ScrollBar = create("Slider", name and name .. "ScrollBar", widget)
        widget.ScrollBar:SetWidth(16)
        widget.ScrollBar:SetPoint("TOPRIGHT")
        widget.ScrollBar:SetPoint("BOTTOMRIGHT")
    elseif template == "UIPanelCloseButton" then
        widget:SetSize(24, 24)
        widget:SetText("×")
        widget:SetScript("OnClick", function(self)
            local owner = self:GetParent()
            if owner and owner ~= UIParent then owner:Hide() end
        end)
    end
    return widget
end

function methods:SetCooldown(start, duration)
    records[self].cooldownStart, records[self].duration = start, duration
end
function methods:GetCooldownTimes()
    local data = records[self]
    return (data.cooldownStart or 0) * 1000, (data.duration or 0) * 1000
end
function methods:SetOwner(owner, anchor)
    records[self].owner, records[self].ownerAnchor = owner, anchor
    self:ClearLines()
end
function methods:GetOwner() return records[self].owner end
function methods:IsOwned(owner) return records[self].owner == owner end
function methods:ClearLines() records[self].lines = {}; records[self].text = "" end
function methods:NumLines() return #(records[self].lines or {}) end
function methods:AddLine(value)
    local data = records[self]
    if #data.lines < 128 then data.lines[#data.lines + 1] = text(value) end
    data.text = table.concat(data.lines, "\n")
end
function methods:AddDoubleLine(left, right) self:AddLine(text(left) .. "    " .. text(right)) end
function methods:GetName() return records[self].name end
function methods:GetObjectType() return records[self].kind end
function methods:IsObjectType(kind) return records[self].kind == kind or kind == "Frame" end
function methods:GetParent() return records[self].parent end
function methods:SetParent(parent)
    if self == UIParent then return end
    if type(parent) == "string" then parent = globals[parent] end
    parent = records[parent] and parent or UIParent
    local current = parent
    while current do
        if current == self then error("A widget cannot parent itself", 2) end
        current = records[current].parent
    end
    local data = records[self]
    if data.parent == parent then return end
    local peers = records[data.parent].children
    for i, peer in ipairs(peers) do if peer == self then table.remove(peers, i); break end end
    table.insert(records[parent].children, self)
    data.parent = parent
end
function methods:CreateMaskTexture(name)
    local mask = self:CreateTexture(name)
    mask:Hide()
    return mask
end
function methods:AddMaskTexture(mask) records[self].mask = mask end
function methods:CreateFontString(name) return create("FontString", name, self) end
function methods:CreateTexture(name, layer)
    local texture = create("Texture", name, self)
    records[texture].layer = layer
    return texture
end
function methods:GetTexture() return records[self].textureId or records[self].texture end
function methods:SetTexture(path)
    records[self].textureId = type(path) == "number" and path or nil
    records[self].texture = type(path) == "string" and text(path) or nil
    return type(path) == "string" or type(path) == "number"
end
function methods:SetHorizTile(value) records[self].tile = not not value end
function methods:SetVertTile(value) records[self].tile = not not value end
function methods:SetTexCoord(a,b,c,d,e,f,g,h)
    if type(a) ~= "number" or type(b) ~= "number" or type(c) ~= "number" or type(d) ~= "number" then return end
    records[self].coords = type(g) == "number" and type(h) == "number" and {a,g,b,h} or {a,b,c,d}
end
function methods:SetColorTexture(r, g, b, a)
    records[self].color = { bounded(r, 1), bounded(g, 1), bounded(b, 1), bounded(a, 1) }
end
function methods:SetSize(width, height) self:SetWidth(width); self:SetHeight(height) end
function methods:SetWidth(value) records[self].width = bounded(value, 0) end
function methods:SetHeight(value) records[self].height = bounded(value, 0) end
local function geometry(widget, path)
    local data = records[widget]
    if widget == UIParent then return 0, 0, data.width, data.height end
    if path[widget] then return 0, 0, 0, 0 end
    path[widget] = true
    local first = data.anchors[data.firstPoint] or { point = "CENTER", relativePoint = "CENTER",
        target = records[data.parent or UIParent].id, x = 0, y = 0 }
    local function locate(anchor)
        local l, b, w, h = geometry(objects[anchor.target], path)
        local point = points[anchor.relativePoint]
        return l + w * point[1] + anchor.x, b + h * point[2] + anchor.y
    end
    local x, y = locate(first)
    local point = points[first.point]
    local width, height = data.width, data.height
    if not width or not height then
        local function extent(axis, origin)
            local best, span = nil, 0
            for _, anchor in pairs(data.anchors) do
                local delta = math.abs(points[anchor.point][axis] - point[axis])
                if delta > 0 and (axis == 1 or data.kind ~= "FontString" or delta == 1)
                    and (delta > span or (delta == span and anchor.order > best.order)) then
                    best, span = anchor, delta
                end
            end
            if best then
                local bx, by = locate(best)
                return ((axis == 1 and bx or by) - origin) / (points[best.point][axis] - point[axis])
            end
        end
        width, height = width or extent(1, x), height or extent(2, y)
    end
    width = math.max(0, width or (data.kind == "FontString" and methods.GetStringWidth(widget) or 0))
    height = math.max(0, height or (data.kind == "FontString" and methods.GetStringHeight(widget) or 0))
    path[widget] = nil
    return x - width * point[1], y - height * point[2], width, height
end
function methods:GetRect() return geometry(self, {}) end
function methods:GetWidth() if records[self].width then return records[self].width end; local _, _, width = self:GetRect(); return width end
function methods:GetHeight() if records[self].height then return records[self].height end; local _, _, _, height = self:GetRect(); return height end
function methods:GetLeft() local left = self:GetRect(); return left end
function methods:GetBottom() local _, bottom = self:GetRect(); return bottom end
function methods:GetRight() return self:GetLeft() + self:GetWidth() end
function methods:GetTop() return self:GetBottom() + self:GetHeight() end
function methods:GetCenter() return self:GetLeft() + self:GetWidth() / 2, self:GetBottom() + self:GetHeight() / 2 end
function methods:GetSize() return self:GetWidth(), self:GetHeight() end
function methods:SetAttribute(key, value)
    local data = records[self]
    data.attributes = data.attributes or {}
    data.attributes[key] = value
end
function methods:GetAttribute(key) local attrs = records[self].attributes; return attrs and attrs[key] end
function methods:IsProtected() return false end
function methods:SetFrameLevel(value) records[self].level = bounded(value, 0) end
function methods:GetFrameLevel() return records[self].level or 0 end
function methods:Raise()
    drawOrder = drawOrder + 1
    records[self].drawOrder = drawOrder
end
function methods:SetFrameStrata(value) records[self].strata = value end
function methods:GetFrameStrata()
    local data = records[self]
    return data.strata or (data.parent and data.parent:GetFrameStrata()) or "MEDIUM"
end
function methods:SetScale(value) records[self].scale = bounded(value, 1) end
function methods:GetScale() return records[self].scale or 1 end
function methods:GetEffectiveScale() return self:GetScale() end
function methods:SetFont(file, size)
    local data = records[self]
    data.font, data.fontSize = type(file) == "string" and text(file) or nil, bounded(size, 12)
    return true
end
function methods:GetFont() local data = records[self]; return data.font or "Fonts/FRIZQT__.TTF", data.fontSize or 12, "" end
function methods:GetStringWidth()
    local data = records[self]
    local value = data.text:gsub("|c%x%x%x%x%x%x%x%x", ""):gsub("|r", "")
    return (utf8.len(value) or #value) * (data.fontSize or 12) * .58
end
function methods:GetStringHeight()
    local data = records[self]
    local lines = 1
    if data.wordWrap and data.width and data.width > 0 then
        lines = math.max(1, math.ceil(self:GetStringWidth() / data.width))
    end
    return lines * (data.fontSize or 12) * 1.25
end
function methods:GetLineHeight() return self:GetStringHeight() end
function methods:GetTextColor()
    local rgba = records[self].textColor or { 1, 1, 1, 1 }
    return table.unpack(rgba)
end
function methods:SetTextColor(r, g, b, a)
    records[self].textColor = { bounded(r, 1), bounded(g, 1), bounded(b, 1), bounded(a, 1) }
end
function methods:SetVertexColor(r, g, b, a)
    records[self].tint = { bounded(r, 1), bounded(g, 1), bounded(b, 1), bounded(a, 1) }
end
function methods:SetAlpha(value) records[self].alpha = bounded(value, 1) end
function methods:GetAlpha() return records[self].alpha or 1 end
function methods:SetBackdropColor(r, g, b, a) self:SetColorTexture(r, g, b, a) end
function methods:SetBackdropBorderColor(r, g, b, a)
    records[self].border = { bounded(r, 1), bounded(g, 1), bounded(b, 1), bounded(a, 1) }
end
function methods:SetJustifyH(value) records[self].justify = value end
function methods:SetJustifyV(value) records[self].justifyV = value end
function methods:SetWordWrap(value) records[self].wordWrap = not not value end
function methods:SetScrollChild(value)
    records[self].scrollChild = value
    if records[value] then
        value:SetParent(self)
        if value:GetNumPoints() == 0 then value:SetPoint("TOPLEFT", self, "TOPLEFT") end
    end
end
function methods:GetScrollChild() return records[self].scrollChild end
function methods:SetVerticalScroll(value) records[self].scroll = bounded(value, 0) end
function methods:SetMultiLine(value) records[self].multiline = not not value end
function methods:SetClipsChildren(value) records[self].clip = not not value end
function methods:GetVerticalScroll() return records[self].scroll or 0 end
function methods:GetVerticalScrollRange()
    local child = self:GetScrollChild()
    return math.max(0, (child and child:GetHeight() or 0) - self:GetHeight())
end
function methods:SetID(value) records[self].widgetId = value end
function methods:GetID() return records[self].widgetId or 0 end
function methods:Clear() records[self].text = "" end
function methods:AddMessage(value)
    local data = records[self]
    data.text = text(data.text .. (data.text == "" and "" or "\n") .. text(value), 400)
end
function methods:IsAtBottom() return true end
function methods:GetScrollOffset() return 0 end
function methods:SetPoint(point, relative, relativePoint, x, y)
    point = points[point] and point or "CENTER"
    if type(relative) == "number" then
        x, y, relative, relativePoint = relative, relativePoint, nil, point
    elseif type(relativePoint) == "number" then
        x, y, relativePoint = relativePoint, x, point
    end
    if type(relative) == "string" then relative = globals[relative] end
    local data = records[self]
    relative = records[relative] and relative or data.parent or UIParent
    relativePoint = points[relativePoint] and relativePoint or point
    data.anchorOrder = (data.anchorOrder or 0) + 1
    data.anchors[point] = { order = data.anchorOrder, point = point, target = records[relative].id,
        relativePoint = relativePoint, x = bounded(x, 0), y = bounded(y, 0) }
    data.firstPoint = data.firstPoint or point
end
function methods:ClearAllPoints()
    local data = records[self]
    data.anchors, data.firstPoint = {}, nil
end
function methods:SetAllPoints(relative)
    self:ClearAllPoints()
    self:SetPoint("TOPLEFT", relative, "TOPLEFT")
    self:SetPoint("BOTTOMRIGHT", relative, "BOTTOMRIGHT")
end
function methods:GetPoint()
    local data = records[self]
    local anchor = data.anchors[data.firstPoint]
    if anchor then return anchor.point, objects[anchor.target], anchor.relativePoint, anchor.x, anchor.y end
end
function methods:GetNumPoints()
    local count = 0
    for _ in pairs(records[self].anchors) do count = count + 1 end
    return count
end
function methods:SetScript(event, handler)
    if handler ~= nil and type(handler) ~= "function" then error("Expected a Lua callback", 2) end
    if type(event) ~= "string" then error("Expected a script name", 2) end
    records[self].scripts[event] = handler
end
function methods:GetScript(event) return records[self].scripts[event] end
function methods:HookScript(event, handler)
    if type(handler) ~= "function" then error("Expected a Lua callback", 2) end
    local hooks = records[self].hooks
    hooks[event] = hooks[event] or {}
    if #hooks[event] < 32 then hooks[event][#hooks[event] + 1] = handler end
end
function methods:RegisterEvent(event) records[self].events[event] = true end
function methods:UnregisterEvent(event) records[self].events[event] = nil end
function methods:UnregisterAllEvents() records[self].events = {} end
function methods:IsEventRegistered(event) return records[self].events[event] == true end
function methods:IsShown() return records[self].shown end
function methods:IsVisible() return visible(self) end
function methods:SetShown(value)
    local data = records[self]
    local nextValue = not not value
    if nextValue == data.shown then return end
    data.shown = nextValue
    if not data.parent or visible(data.parent) then
        local function notify(widget)
            local entry = records[widget]
            local children = {}
            for index, child in ipairs(entry.children) do children[index] = child end
            script(widget, nextValue and "OnShow" or "OnHide")
            for _, child in ipairs(children) do
                if records[child].shown and records[child].parent == widget and visible(child) == nextValue then notify(child) end
            end
        end
        notify(self)
    end
end
function methods:Show() self:SetShown(true) end
function methods:Hide() self:SetShown(false) end
function methods:SetEnabled(value) records[self].enabled = not not value end
function methods:Enable() self:SetEnabled(true) end
function methods:Disable() self:SetEnabled(false) end
function methods:IsEnabled() return records[self].enabled end
function methods:SetText(value)
    local data = records[self]
    data.text = text(value)
    if data.kind == "GameTooltip" then self:ClearLines(); self:AddLine(value)
    elseif data.fontString then data.fontString:SetText(value) end
    if data.kind == "EditBox" then script(self, "OnTextChanged", false) end
end
function methods:GetText() return records[self].text end
function methods:GetNumber() return tonumber(self:GetText()) or 0 end
function methods:SetNumber(value) self:SetText(value) end
function methods:HasFocus() return records[self].focused == true end
function methods:SetFocus()
    if self:HasFocus() then return end
    records[self].focused = true
    script(self, "OnEditFocusGained")
end
function methods:ClearFocus()
    if not self:HasFocus() then return end
    records[self].focused = false
    script(self, "OnEditFocusLost")
end
function methods:SetChecked(value) records[self].checked = not not value end
function methods:GetChecked() return records[self].checked end
function methods:SetMinMaxValues(min, max)
    local data = records[self]
    data.min = bounded(min, 0)
    data.max = math.max(data.min, bounded(max, 100))
end
function methods:GetMinMaxValues() local data = records[self]; return data.min, data.max end
function methods:SetValueStep(value) records[self].step = math.max(0.001, bounded(value, 1)) end
function methods:SetValue(value)
    local data = records[self]
    value = math.max(data.min, math.min(data.max, bounded(value, data.min)))
    if value == data.value then return end
    data.value = value
    script(self, "OnValueChanged", value)
end
function methods:GetValue() return records[self].value end
function methods:Click(button, down)
    if not self:IsEnabled() or not visible(self) then return end
    local data = records[self]
    if data.kind == "CheckButton" then self:SetChecked(not self:GetChecked()) end
    script(self, "PreClick", button or "LeftButton", down == true)
    script(self, "OnClick", button or "LeftButton", down == true)
    script(self, "PostClick", button or "LeftButton", down == true)
end

function methods:SetFixedFrameLevel(value) records[self].fixedLevel = value end
function methods:SetFixedFrameStrata(value) records[self].fixedStrata = value end
function methods:GetVertexColor() return table.unpack(records[self].tint or {1,1,1,1}) end

function methods:GetZoom() return records[self].zoom or 0 end
function methods:SetZoom(value) records[self].zoom = value end

function methods:IsMouseOver() return false end
function methods:HasScript(event)
    return records[self].scripts[event] ~= nil or event == "OnShow" or event == "OnHide" or event == "OnUpdate"
        or ((records[self].kind == "Button" or records[self].kind == "CheckButton") and event == "OnClick")
end

methods.GetUnboundedStringWidth = methods.GetStringWidth

function methods:SetRotation(radians) records[self].rotation = radians end

local cosmetic = {
    "SetBlendMode", "SetSnapToPixelGrid", "SetTexelSnappingBias", "SetAutoFocus", "SetMaxLetters", "SetMaxBytes", "SetNumeric",
    "SetFontObject", "SetTextInsets", "SetAtlas", "SetShadowOffset", "SetShadowColor", "SetMaxLines",
    "SetMovable", "SetResizable", "SetResizeBounds", "SetClampedToScreen", "EnableMouse", "EnableMouseWheel",
    "RegisterForClicks", "RegisterForDrag", "SetBackdrop", "SetHighlightTexture",
    "SetNormalTexture", "SetPushedTexture", "SetDisabledTexture", "SetStatusBarTexture", "SetStatusBarColor",
    "SetObeyStepOnDrag", "SetOrientation", "SetSpacing", "HighlightText", "SetCursorPosition",
    "SetFlattensRenderLayers", "SetDrawLayer", "SetDesaturated", "SetHitRectInsets", "SetIgnoreParentAlpha",
    "SetIgnoreParentScale", "SetToplevel", "SetMinResize", "SetMaxResize", "StopMovingOrSizing", "StartMoving",
    "SetPropagateKeyboardInput", "SetPropagateMouseMotion", "SetPropagateMouseClicks",
    "SetInsertMode", "SetTimeVisible", "SetFading", "ScrollUp", "ScrollDown", "ScrollToBottom",
}
for _, name in ipairs(cosmetic) do methods[name] = function() end end

function methods:SetFontString(font) records[self].fontString = font end
function methods:GetFontString()
    local data = records[self]
    if not data.fontString then
        data.fontString = self:CreateFontString()
        data.fontString:SetText(self:GetText())
    end
    return data.fontString
end
function methods:GetTextWidth() return self:GetFontString():GetStringWidth() end
for _, state in ipairs({ "Normal", "Highlight", "Disabled", "Pushed", "Thumb", "Checked", "DisabledChecked" }) do
    methods["Set" .. state .. "FontObject"] = function(self, font) records[self][state .. "Font"] = font end
    methods["Set" .. state .. "Atlas"] = function(self, atlas)
        self["Set" .. state .. "Texture"](self, nil)
        records[self][state]:SetAtlas(atlas, true)
    end
    methods["Get" .. state .. "Texture"] = function(self) return records[self][state] end
    methods["Set" .. state .. "Texture"] = function(self, value)
        local data = records[self]
        if records[value] then data[state] = value
        else
            data[state] = data[state] or self:CreateTexture(nil, state == "Normal" and "BACKGROUND" or "HIGHLIGHT")
            data[state]:SetTexture(value)
        end
    end
end
function methods:GetRegions()
    local regions = {}
    for _, child in ipairs(records[self].children) do
        local kind = records[child].kind
        if kind == "Texture" or kind == "FontString" then regions[#regions+1] = child end
    end
    return table.unpack(regions)
end
function methods:SetupMenu(generator)
    records[self].menuGenerator = generator
    self:SetScript("OnClick", function(button)
        if button:IsMenuOpen() then button:CloseMenu() else button:OpenMenu() end
    end)
    self:GenerateMenu()
end
function methods:GenerateMenu()
    local data = records[self]
    local menu = { SetScrollMode = function(root, height) root.height = height end }
    local index = 0
    data.menuRows = data.menuRows or {}
    for _, row in ipairs(data.menuRows) do row:Hide() end
    function menu:CreateRadio(label, selected, choose, value)
        if selected(value) then self.dropdown:SetText(label) end
        local entry = { AddInitializer = function(item, callback) item.initialize = callback end }
        if not data.menuOpen then return entry end
        index = index + 1
        local row = data.menuRows[index] or CreateFrame("Button", nil, self.dropdown)
        data.menuRows[index] = row
        row:SetPoint("TOPLEFT", self.dropdown, "BOTTOMLEFT", 0, -(index-1)*22)
        row:SetSize(self.dropdown:GetWidth(), 22)
        row:SetText(label)
        row:SetScript("OnClick", function() choose(value); self.dropdown:CloseMenu() end)
        row:Show()
        return entry
    end
    menu.dropdown = self
    data.menuGenerator(self, menu)
end
function methods:IsMenuOpen() return records[self].menuOpen == true end
function methods:OpenMenu() records[self].menuOpen = true; self:GenerateMenu() end
function methods:CloseMenu() records[self].menuOpen = false; self:GenerateMenu() end
function methods:SetAtlas(atlas, useSize)
    records[self].atlas = atlas
    if useSize and type(atlas) == "string" and atlas:match("^common%-sidetab") then self:SetSize(50, 50) end
end
local animationMethods = {}
for _, field in ipairs({ "Offset", "Smoothing", "Order", "Duration", "FromAlpha", "ToAlpha", "Scale",
    "ScaleFrom", "ScaleTo", "Degrees", "Origin", "Looping", "ToFinalAlpha", "StartDelay", "EndDelay" }) do
    animationMethods["Set" .. field] = function(self, value) self[field] = value end
end
function animationMethods:SetScript(event, callback) self.scripts[event] = callback end
function animationMethods:CreateAnimation()
    return setmetatable({ scripts = {} }, { __index = animationMethods })
end
function animationMethods:Stop() self.playing = false; self.run = (self.run or 0) + 1 end
function animationMethods:IsPlaying() return self.playing == true end
function animationMethods:Play()
    self:Stop()
    self.playing = true
    local run = self.run
    if self.scripts.OnPlay then self.scripts.OnPlay(self) end
    if self.Looping == "REPEAT" or self.Looping == "BOUNCE" then return end
    C_Timer.After(.05, function()
        if self.run ~= run then return end
        self.playing = false
        if self.scripts.OnFinished then self.scripts.OnFinished(self) end
    end)
end
methods.CreateAnimationGroup = animationMethods.CreateAnimation

function Mixin(object, ...)
    for index = 1, select("#", ...) do
        for key, value in pairs(select(index, ...)) do object[key] = value end
    end
    return object
end
function CreateFromMixins(...) return Mixin({}, ...) end
unpack = table.unpack
tinsert, tremove, wipe = table.insert, table.remove, function(value)
    for key in pairs(value) do value[key] = nil end
    return value
end

local function recordError(ok, value)
    if not ok then
        if loading and not firstLoadError then firstLoadError = text(value, 550) end
        print("Lua error:", value)
    end
end

function api.configure(build, number, interface, project)
    GetBuildInfo = function() return build, number, "", interface end
    WOW_PROJECT_ID = project
    WOW_PROJECT_MAINLINE, WOW_PROJECT_CLASSIC, WOW_PROJECT_BURNING_CRUSADE_CLASSIC, WOW_PROJECT_MISTS_CLASSIC = 1, 2, 5, 19
    if project == 18 then WOW_PROJECT_CAMELOT = project end
end

function api.environment(source, scenario)
    assert(compile(source, "@StudioEnvironment", "t", globals))(scenario)
    UIParent:SetSize(1440, 900)
end

function api.declare(name) StudioDeclareAddon(name) end
function api.manifest(name, metadata) StudioRegisterManifest(name, metadata) end

function api.source(name, path, source)
    local chunk, issue = compile(source, "@" .. name .. "/" .. path, "t", globals)
    if not chunk then
        StudioMarkAddonError(name)
        recordError(false, issue)
        return
    end
    addons[name] = addons[name] or {}
    local ok, result = safeCall(chunk, name, addons[name])
    if not ok then StudioMarkAddonError(name) end
    recordError(ok, result)
end

local function fromXml(frame, parent, sourceKey)
    local widget = CreateFrame(frame.kind, frame.name, parent, frame.template)
    if parent and frame.key then parent[frame.key] = widget end
    widget:SetSize(frame.width, frame.height)
    widget:SetText(frame.text)
    if frame.hidden then records[widget].shown = false end
    widget:SetPoint(frame.point, frame.relative, frame.relativePoint, frame.x, frame.y)
    if frame.mixin and type(globals[frame.mixin]) == "table" then Mixin(widget, globals[frame.mixin]) end
    for _, entry in ipairs(frame.scripts) do
        local handler = entry.name and globals[entry.name] or entry.method and widget[entry.method]
        if entry.code then
            local chunk, issue = compile("return function(self, ...)\nlocal button, down = ...\n" .. entry.code ..
                "\nend", "=" .. entry.event, "t", globals)
            if chunk then
                handler = chunk()
                inlineLocations[handler] = { key = sourceKey, line = entry.line }
            else recordError(false, sourceKey .. ":" .. entry.line .. ": " .. issue) end
        end
        if type(handler) == "function" then widget:SetScript(entry.event, handler)
        else recordError(false, sourceKey .. ":" .. entry.line .. ": Lua handler unavailable: " .. (entry.name or entry.method or entry.event)) end
    end
    for _, nested in ipairs(frame.children) do fromXml(nested, widget, sourceKey) end
    recordError(safeCall(script, widget, "OnLoad"))
end

function api.xml(frames, sourceKey)
    for _, frame in ipairs(frames) do recordError(safeCall(fromXml, frame, UIParent, sourceKey)) end
end

function api.loaded(name)
    StudioMarkAddonLoaded(name)
    for _, widget in ipairs(objects) do
        if records[widget].events.ADDON_LOADED then recordError(safeCall(script, widget, "OnEvent", "ADDON_LOADED", name)) end
    end
end

function api.finish()
    for _, event in ipairs({ "PLAYER_LOGIN", "PLAYER_ENTERING_WORLD", "QUEST_LOG_UPDATE", "QUEST_LOG_UPDATE" }) do
        for _, widget in ipairs(objects) do
            if records[widget].events[event] then
                if event == "PLAYER_ENTERING_WORLD" then recordError(safeCall(script, widget, "OnEvent", event, true, false))
                else recordError(safeCall(script, widget, "OnEvent", event)) end
            end
        end
    end
    loading = false
end
function api.advance(seconds)
    StudioAdvance(seconds)
end

function api.interact(id, kind, value)
    StudioAdvance(.15)
    if kind == "command" then
        local command, rest = value:match("^%s*(/%S+)%s*(.-)%s*$")
        if command then
            for key, handler in pairs(SlashCmdList) do
                for i = 1, 20 do
                    local alias = globals["SLASH_" .. key .. i]
                    if not alias then break end
                    if type(handler) == "function" and alias:lower() == command:lower() then
                        recordError(safeCall(handler, rest))
                        return
                    end
                end
            end
        end
        print("Unknown preview slash command:", command or value)
        return
    end
    local widget = objects[id]
    if not widget then return end
    local data = records[widget]
    if not data.enabled or not visible(widget) then return end
    if kind == "click" and (data.kind == "Button" or data.kind == "CheckButton") then
        recordError(safeCall(widget.Click, widget, "LeftButton", false))
    elseif kind == "text" and data.kind == "EditBox" then
        if value ~= data.text then
            data.text = text(value)
            recordError(safeCall(script, widget, "OnTextChanged", true))
        end
    elseif (kind == "enter" or kind == "escape") and data.kind == "EditBox" then
        recordError(safeCall(script, widget, kind == "enter" and "OnEnterPressed" or "OnEscapePressed"))
    elseif kind == "value" and data.kind == "Slider" then
        recordError(safeCall(widget.SetValue, widget, value))
    end
end

function api.snapshot()
    local snapshot = {}
    for id = 2, #objects do
        local data = records[objects[id]]
        local click = data.scripts.OnClick or (data.hooks.OnClick and data.hooks.OnClick[1])
        snapshot[#snapshot + 1] = {
            id = data.id, parent = records[data.parent] and records[data.parent].id or 1,
            kind = data.kind, name = data.name, width = data.width, height = data.height, title = data.title,
            clickSource = click and (inlineLocations[click] or functionLocation(click)),
            first = data.firstPoint, anchor = data.anchors,
            shown = data.shown, enabled = data.enabled, text = data.text, checked = data.checked,
            min = data.min, max = data.max, value = data.value, step = data.step, color = data.color,
            textColor = data.textColor, font = data.font, fontSize = data.fontSize, justify = data.justify,
            justifyV = data.justifyV, wordWrap = data.wordWrap, alpha = data.alpha,
            tint = data.tint, border = data.border, texture = data.texture, textureId = data.textureId, tile = data.tile, layer = data.layer,
            coords = data.coords, multiline = data.multiline, clip = data.clip, scrollable = data.scrollChild ~= nil,
            strata = data.strata, level = data.level, drawOrder = data.drawOrder,
        }
    end
    return { widgets = snapshot, messages = log, loadError = firstLoadError }
end

function loadstring(source, name)
    if type(source) ~= "string" or #source > 3000000 then return nil, "Invalid preview Lua source" end
    return compile(source, "=" .. text(name or "dynamic Lua", 100), "t", globals)
end
load, loadfile, dofile, collectgarbage = nil, nil, nil, nil
return api
