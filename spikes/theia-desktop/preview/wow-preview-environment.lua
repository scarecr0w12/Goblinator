local guild = ... == "guild"
local now, pending = 0, {}
local epoch = 1764547200
local function noop() end
local function falseValue() return false end
local function zero() return 0 end
local function suppress()
    print("Game action simulated locally")
end
-- WoW accepts fractional inputs to integer format specifiers as Lua 5.1 does.
local format53 = string.format
function string.format(pattern, ...)
    local arguments, index = table.pack(...), 0
    for percent in pattern:gmatch("%%[-+ #0%d%.]*[%%a-zA-Z]") do
        local kind = percent:sub(-1)
        if kind ~= "%" then
            index = index + 1
            local value = arguments[index]
            if type(value) == "number" and kind:match("[cdioxXu]") then
                arguments[index] = value < 0 and math.ceil(value) or math.floor(value)
            end
        end
    end
    return format53(pattern, table.unpack(arguments, 1, arguments.n))
end

SlashCmdList, UISpecialFrames, StaticPopupDialogs, UIParentManagedFramePositions = {}, {}, {}, {}
Enum = { AddOnEnableState = { None = 0, Some = 1, All = 2 } }
NUM_CHAT_WINDOWS = 1
function geterrorhandler() return print end
function seterrorhandler() end
function securecallfunction(callback, ...) return callback(...) end
function securecall(callback, ...)
    if type(callback) == "string" then callback = _G[callback] end
    if type(callback) == "function" then return callback(...) end
end
function debugstack() return "Goblinator simulation" end
function debugprofilestop() return now * 1000 end
function GetTime() return now end
GetTimePreciseSec = GetTime
function GetServerTime() return epoch + math.floor(now) end
time = GetServerTime
function date(format)
    if format == "*t" or format == "!*t" then
        return { year = 2025, month = 12, day = 1, hour = 0, min = 0, sec = 0, wday = 2, yday = 335 }
    end
    return "2025-12-01"
end
function GetLocale() return "enUS" end
function GetCurrentRegion() return 1 end
function GetCurrentRegionName() return "US" end
function GetRealmName() return "Preview Realm" end
function GetNormalizedRealmName() return "PreviewRealm" end
function IsLoggedIn() return true end
function IsInGuild() return guild end
function IsGuildLeader() return guild end
function GetGuildInfo(unit)
    if guild and (unit == "player" or unit == "Previewer") then return "Preview Guild", "Guild Master", 0, "Preview Realm" end
end
function UnitName(unit) if unit == "player" then return "Previewer", "Preview Realm" end end
UnitFullName = UnitName
UnitNameUnmodified = UnitName
function UnitGUID(unit) if unit == "player" then return "Player-1-00000001" end end
function UnitClass(unit) if unit == "player" then return "Mage", "MAGE", 8 end end
function UnitRace(unit) if unit == "player" then return "Human", "Human", 1 end end
function UnitSex(unit) return unit == "player" and 2 or 1 end
function GetFramerate() return 60 end
function GetInventoryItemLink() end
function UnitFactionGroup(unit) if unit == "player" then return "Alliance" end end
function UnitLevel(unit) return unit == "player" and 60 or 0 end
function UnitHealthMax(unit) return unit == "player" and 100 or 0 end
function UnitPowerMax(unit) return unit == "player" and 100 or 0 end
function UnitStat(unit) return unit == "player" and 10 or 0 end
function GetMaxPlayerLevel() return 60 end
function GetMaxLevelForPlayerExpansion() return 60 end
function UnitExists(unit) return unit == "player" end
function UnitIsUnit(a, b) return a == b end
function UnitIsPlayer(unit) return unit == "player" end
function IsInGroup() return false end
IsInRaid, IsInInstance, InCombatLockdown, UnitAffectingCombat = falseValue, falseValue, falseValue, falseValue
function GetInstanceInfo() return "", "none", 0, "", 0, 0, false, 0, 0 end
GetNumGroupMembers, GetNumSubgroupMembers, GetMoney = zero, zero, zero
function GetZoneText() return "Stormwind City" end
GetRealZoneText = GetZoneText
function GetNumGuildMembers() return guild and 2 or 0, guild and 2 or 0 end
function GetGuildRosterInfo(index)
    if guild and (index == 1 or index == 2) then
        return (index == 1 and "Previewer-PreviewRealm" or "Samplemember-PreviewRealm"),
            (index == 1 and "Guild Master" or "Member"), (index == 1 and 0 or 2), 60, "Mage",
            "Stormwind City", "", "", true, 0, "MAGE", 0, 0, false, 0, 0, "Player-1-0000000" .. index
    end
end
function GuildControlGetNumRanks() return guild and 3 or 0 end
function GuildControlGetRankName(index) return ({"Guild Master", "Officer", "Member"})[index] end
CanEditOfficerNote, CanEditPublicNote, CanGuildInvite = IsGuildLeader, IsGuildLeader, IsGuildLeader
GuildRoster, SetGuildRosterShowOffline = noop, noop
function GetGuildRosterShowOffline() return true end
function GetGuildRosterMOTD() return "Welcome to Preview Guild" end
function GetGuildInfoText() return "" end
function GetGuildFactionGroup() return "Alliance" end

local loading, installed, failures, manifests, names = {}, {}, {}, {}, {}
function StudioRegisterManifest(name, metadata)
    local key = name:lower()
    if not manifests[key] then names[#names + 1] = name end
    manifests[key] = metadata or {}
end
function StudioDeclareAddon(name) loading[name:lower()] = true end
function StudioMarkAddonLoaded(name)
    local key = name:lower()
    loading[key], installed[key] = nil, true
end
function StudioMarkAddonError(name) failures[name:lower()] = true end
local function addonName(value) return type(value) == "number" and names[value] or value end
local readMetadata = StudioReadMetadata
StudioReadMetadata = nil
local function addonMetadata(value, key)
    local name = addonName(value)
    return type(name) == "string" and readMetadata(name, key) or nil
end
C_AddOns = {
    IsAddOnLoaded = function(value)
        local name = addonName(value)
        if type(name) ~= "string" then return false, false end
        local key = name:lower()
        return loading[key] == true or installed[key] == true, installed[key] == true
    end,
    GetAddOnMetadata = addonMetadata,
    GetAddOnName = addonName,
    GetAddOnTitle = function(name) return addonMetadata(name, "title") or addonName(name) end,
    GetAddOnNotes = function(name) return addonMetadata(name, "notes") end,
    DoesAddOnExist = function(value)
        local name = addonName(value)
        return type(name) == "string" and manifests[name:lower()] ~= nil
    end,
    DoesAddOnHaveLoadError = function(value)
        local name = addonName(value)
        return type(name) == "string" and failures[name:lower()] == true
    end,
    GetAddOnInfo = function(value)
        local name = addonName(value)
        if type(name) == "string" and manifests[name:lower()] then
            return name, addonMetadata(name, "title") or name, addonMetadata(name, "notes") or "", true
        end
    end,
    LoadAddOn = function(name) return C_AddOns.IsAddOnLoaded(name) end,
    GetNumAddOns = function() return #names end,
    GetAddOnEnableState = function(name) return C_AddOns.DoesAddOnExist(name) and 2 or 0 end,
    IsAddOnLoadOnDemand = function(name) return addonMetadata(name, "loadondemand") == "1" end,
}
IsAddOnLoaded, GetAddOnMetadata, LoadAddOn = C_AddOns.IsAddOnLoaded, C_AddOns.GetAddOnMetadata, C_AddOns.LoadAddOn
C_GuildInfo = { GuildRoster = noop }
C_ChatInfo = { RegisterAddonMessagePrefix = function() return true end, SendAddonMessage = noop, SendChatMessage = suppress }
SendAddonMessage, SendChatMessage = C_ChatInfo.SendAddonMessage, C_ChatInfo.SendChatMessage
InviteUnit, GuildInvite, GuildUninvite, GuildPromote, GuildDemote, LeaveParty = suppress, suppress, suppress, suppress, suppress, suppress
JoinChannelByName, LeaveChannelByName = suppress, suppress
function GetChannelList() return 1, "General", false, 2, "Trade", false, 3, "LookingForGroup", false end
function GetChannelName(name) if name == "Trade" or name == 2 then return 2, "Trade" end; return 3, "LookingForGroup" end
function GetCVar() return "0" end
function GetCVarBool() return false end
function GetPhysicalScreenSize() return 1440, 900 end
function GetScreenWidth() return 1440 end
function GetScreenHeight() return 900 end
function GetCursorPosition() return 0, 0 end
function PlaySound() end
function ChatFrame_AddMessageEventFilter() end
function ChatFrame_RemoveMessageEventFilter() end
function tContains(list, value) for _, item in pairs(list) do if item == value then return true end end; return false end
function table.maxn(list)
    local max = 0
    for index in pairs(list) do if type(index) == "number" and index > max then max = index end end
    return max
end
strlower, strupper, strfind, strsub, format, strlen = string.lower, string.upper, string.find, string.sub, string.format, string.len
strmatch, strgsub, strrep = string.match, string.gsub, string.rep
gsub, gmatch, strbyte, strchar = string.gsub, string.gmatch, string.byte, string.char
floor, ceil, abs, min, max, sqrt, random = math.floor, math.ceil, math.abs, math.min, math.max, math.sqrt, math.random
function getglobal(name) return _G[name] end
function setglobal(name, value) _G[name] = value end
PLAYERSTAT_SPELL_COMBAT, PLAYERSTAT_MELEE_COMBAT, PLAYERSTAT_RANGED_COMBAT = "Spell", "Melee", "Ranged"
function PanelTemplates_SetNumTabs(frame, count) frame.numTabs = count end
function PanelTemplates_SetTab(frame, index) frame.selectedTab = index end
function PanelTemplates_GetSelectedTab(frame) return frame.selectedTab end
PanelTemplates_UpdateTabs, PanelTemplates_TabResize = noop, noop
bit = {
    band = function(a, ...) for i = 1, select("#", ...) do a = a & select(i, ...) end; return a end,
    bor = function(a, ...) for i = 1, select("#", ...) do a = a | select(i, ...) end; return a end,
    bxor = function(a, ...) for i = 1, select("#", ...) do a = a ~ select(i, ...) end; return a end,
    bnot = function(a) return ~a end,
    lshift = function(a, b) return a << (b & 31) end,
    rshift = function(a, b) return a >> (b & 31) end,
}
function strtrim(value) return (value:gsub("^%s+", ""):gsub("%s+$", "")) end
function strsplit(separator, value)
    if separator == "" then return value end
    local start, result = 1, {}
    while #result < 200 do
        local first, last = value:find(separator, start, true)
        if not first then break end
        result[#result + 1] = value:sub(start, first - 1)
        start = last + 1
    end
    result[#result + 1] = value:sub(start)
    return table.unpack(result)
end
function CopyTable(value)
    if type(value) ~= "table" then return value end
    local result = {}
    for key, entry in pairs(value) do result[key] = CopyTable(entry) end
    return result
end
function hooksecurefunc(target, key, hook)
    if type(target) == "string" then hook, key, target = key, target, _G end
    local original = type(target) == "table" and target[key]
    if type(original) ~= "function" or type(hook) ~= "function" then return end
    target[key] = function(...)
        local result = table.pack(original(...))
        hook(...)
        return table.unpack(result, 1, result.n)
    end
end
RAID_CLASS_COLORS = { MAGE = { r = .25, g = .78, b = .92, colorStr = "ff40c7eb" } }
LOCALIZED_CLASS_NAMES_MALE, LOCALIZED_CLASS_NAMES_FEMALE = { MAGE = "Mage" }, { MAGE = "Mage" }
GameFontNormal, GameFontHighlight, GameFontNormalSmall, GameFontHighlightSmall = {}, {}, {}, {}
function CreateColor(r, g, b, a)
    return { r = r, g = g, b = b, a = a or 1, GetRGB = function(self) return self.r, self.g, self.b end }
end
function CreateTextureMarkup() return "" end
function CreateAtlasMarkup() return "" end
function CreateFont(name) local frame = UIParent:CreateFontString(name); frame:Hide(); return frame end

local function schedule(seconds, callback, count, interval)
    local work = { cancelled = false, Cancel = function(self) self.cancelled = true end,
        IsCancelled = function(self) return self.cancelled end }
    if type(callback) ~= "function" or #pending >= 800 then return work end
    local lag = math.max(.01, math.min(3600, tonumber(seconds) or 0))
    pending[#pending + 1] = { at = now + lag, callback = callback, work = work, count = count, interval = interval and lag }
    return work
end
C_Timer = {
    After = function(seconds, callback) schedule(seconds, callback) end,
    NewTimer = function(seconds, callback) return schedule(seconds, callback) end,
    NewTicker = function(seconds, callback, count) return schedule(seconds, callback, count or 200, true) end,
}
function StudioAdvance(seconds)
    now = now + seconds
    local ready, waiting = {}, {}
    for _, entry in ipairs(pending) do
        if not entry.work.cancelled then
            local queue = entry.at <= now and #ready < 64 and ready or waiting
            queue[#queue + 1] = entry
        end
    end
    pending = waiting
    for _, entry in ipairs(ready) do
        local ok, issue = pcall(entry.callback, entry.work)
        if not ok then print("Lua timer error:", issue) end
        if entry.interval and entry.count > 1 and not entry.work.cancelled and #pending < 800 then
            entry.count, entry.at = entry.count - 1, now + entry.interval
            pending[#pending + 1] = entry
        end
    end
end

-- Client-owned frames are created when an addon first references them.
local builtinFrames = { ChatFrame1 = "ScrollingMessageFrame", Minimap = "Frame", GameTooltip = "GameTooltip", ItemRefTooltip = "GameTooltip", WorldMapFrame = "Frame" }
setmetatable(_G, { __index = function(_, name)
    if name == "DEFAULT_CHAT_FRAME" then return ChatFrame1 end
    local kind = builtinFrames[name]
    if kind then
        local frame = CreateFrame(kind, name, UIParent)
        if name == "ChatFrame1" then
            frame.AddMessage = function(_, message) print(message) end
            frame:Hide()
        elseif name == "SettingsPanel" then
            frame:Hide()
            frame.Container = CreateFrame("Frame", nil, frame)
            frame.Container.SettingsCanvas = CreateFrame("Frame", nil, frame.Container)
            frame.Container.SettingsCanvas:SetSize(620, 540)
        elseif name == "ObjectiveTrackerFrame" then frame:SetPoint("TOPRIGHT", UIParent, "TOPRIGHT", -32, -200)
        elseif name == "Minimap" then frame:SetSize(140, 140); frame:SetPoint("TOPRIGHT")
        elseif name == "WorldMapFrame" then
            frame:Hide()
            local canvas = CreateFrame("Frame", nil, frame)
            frame.pinPools, frame.dataProviders = {}, {}
            frame.ScrollContainer = canvas
            function frame:GetCanvas() return canvas end
            function frame:GetCanvasContainer() return canvas end
            function frame:AddDataProvider(provider)
                self.dataProviders[provider] = true
                if provider.OnAdded then provider:OnAdded(self) end
            end
            function frame:RemoveAllPinsByTemplate(template)
                local pool = self.pinPools[template]
                if pool then pool:ReleaseAll() end
            end
            function frame:EnumeratePinsByTemplate(template)
                local pool = self.pinPools[template]
                return pairs(pool and pool.active or {})
            end
            function frame:GetMapID() return self.mapID or 1453 end
        end
        return frame
    end
end })
function getfenv(level)
    if level == nil or type(level) == "number" or type(level) == "function" then return _G end
    error("Invalid function environment", 2)
end
function UnitClassBase(unit) if unit == "player" then return "MAGE", 8 end end
string.trim = strtrim
function CreateVector2D(x, y)
    return { x = x, y = y, GetXY = function(self) return self.x, self.y end,
        SetXY = function(self, a, b) self.x, self.y = a, b end }
end
C_Map = { GetMapInfo = noop, GetMapChildrenInfo = function() return {} end,
    GetBestMapForUnit = function(unit) if unit == "player" then return 1453 end end,
    GetPlayerMapPosition = function(id, unit) if id == 1453 and unit == "player" then return CreateVector2D(.5,.5) end end,
    GetWorldPosFromMapPos = noop }
C_QuestLog = { GetNumQuestWatches = zero, GetNumQuestLogEntries = function() return 0, 0 end,
    GetQuestObjectives = function() return {} end, GetInfo = noop, GetLogIndexForQuestID = noop,
    GetAllCompletedQuestIDs = function() return {} end, IsQuestFlaggedCompleted = falseValue }
C_CurrencyInfo = { GetCoinTextureString = function(copper) return tostring(copper) .. "c" end }
C_Item = { GetItemInfo = noop, GetItemInfoInstant = noop }
MapCanvasDataProviderMixin = { OnAdded = function(self, map) self.map = map end,
    GetMap = function(self) return self.map end, OnMapChanged = noop }
MapCanvasPinMixin = {}
EventRegistry = { callbacks = {} }
function EventRegistry:RegisterCallback(event, callback, owner)
    self.callbacks[event] = self.callbacks[event] or {}
    self.callbacks[event][owner or callback] = callback
end
function EventRegistry:TriggerEvent(event, ...)
    for owner, callback in pairs(self.callbacks[event] or {}) do callback(owner, ...) end
end
function EventRegistry:UnregisterCallback(event, owner)
    if self.callbacks[event] then self.callbacks[event][owner] = nil end
end
QUEST_MONSTERS_KILLED, QUEST_ITEMS_NEEDED, QUEST_OBJECTS_FOUND = "%s slain: %d/%d", "%s: %d/%d", "%s: %d/%d"
ERR_QUEST_ACCEPTED_S, ERR_QUEST_COMPLETE_S = "Quest accepted: %s", "%s completed."


C_UIFileAsset = { IsKnownFile = function(file) return type(file) == "string" and file:lower():match("^fonts[\\/]") ~= nil end }
function UnitPosition(unit) if unit == "player" then return -8800, 600, 0, 0 end end
function CreateFramePool(kind, parent, template, reset)
    local pool = { free = {}, active = {} }
    function pool:Acquire()
        local frame = table.remove(self.free)
        local fresh = not frame
        frame = frame or CreateFrame(kind, nil, parent, template)
        self.active[frame] = true
        return frame, fresh
    end
    function pool:Release(frame)
        if not self.active[frame] then return end
        self.active[frame] = nil
        if reset then reset(self, frame) else frame:Hide(); frame:ClearAllPoints() end
        self.free[#self.free+1] = frame
    end
    function pool:ReleaseAll() for frame in pairs(self.active) do self:Release(frame) end end
    function pool:EnumerateActive() return pairs(self.active) end
    return pool
end
-- Lua 5.1 accepts an escaped punctuation character in a replacement string.
local strictGsub = string.gsub
function string.gsub(value, pattern, replacement, ...)
    if type(replacement) == "string" then
        replacement = strictGsub(replacement, "%%(.)", function(ch)
            return ch:match("[%%0-9]") and ("%" .. ch) or ch
        end)
    end
    return strictGsub(value, pattern, replacement, ...)
end
gsub, strgsub = string.gsub, string.gsub


Enum.UIMapType = { Cosmic=0, World=1, Continent=2, Zone=3, Dungeon=4, Micro=5, Orphan=6 }
table.getn = function(list) return #list end

Settings = { categories = {} }
function Settings.RegisterCanvasLayoutCategory(canvas, name)
    canvas:Hide()
    local category = { ID = name, name = name, canvas = canvas }
    function category:GetID() return self.ID end
    return category
end
function Settings.RegisterCanvasLayoutSubcategory(parent, canvas, name)
    local category = Settings.RegisterCanvasLayoutCategory(canvas, name)
    category.ID = parent.ID .. "/" .. name
    category.parent = parent
    return category
end
function Settings.RegisterAddOnCategory(category) Settings.categories[category.ID] = category end

C_Calendar = { OpenCalendar = noop, SetMonth = noop, GetNumDayEvents = zero, GetHolidayInfo = noop,
    GetMonthInfo = function() return { month = 12, year = 2025, firstWeekday = 2, numDays = 31 } end }
C_DateAndTime = { GetCurrentCalendarTime = function()
    return { year=2025, month=12, monthDay=1, weekday=2, hour=0, minute=0 }
end, GetSecondsUntilDailyReset = function() return 86400 - now % 86400 end }


C_GossipInfo = { GetFriendshipReputation = noop }
C_Reputation = { GetFactionDataByID = noop, GetNumFactions = zero }
GetFactionInfoByID, GetNumFactions, GetNumSkillLines = noop, zero, zero


function GetUnitName(unit) return (UnitName(unit)) end

table.wipe = wipe

issecretvalue = falseValue
local bindings = {}
function GetBindingKey(command)
    for key, value in pairs(bindings) do if value == command then return key end end
end
function SetBinding(key, command) bindings[key] = command; return true end
function GetBindingAction(key) return bindings[key] or "" end
GetCurrentBindingSet = function() return 1 end
SaveBindings = noop
C_KeyBindings = { GetBindingByKey = function(key) return bindings[key] end }

LinkUtil = { handlers = {} }
function LinkUtil.RegisterLinkHandler(kind, handler) LinkUtil.handlers[kind] = handler end
builtinFrames.DurabilityFrame = "Frame"
builtinFrames.ObjectiveTrackerFrame = "Frame"

C_Reputation.ExpandFactionHeader = noop
C_Reputation.GetFactionDataByIndex = noop
IsControlKeyDown, IsShiftKeyDown, IsAltKeyDown = falseValue, falseValue, falseValue

function RegisterStateDriver(frame, state, options)
    for clause in options:gmatch("[^;]+") do
        local test, action = clause:match("^%s*%[([^%]]+)%]%s*(%S+)")
        if not test or test == "nocombat" then
            action = action or strtrim(clause)
            if state == "visibility" then frame:SetShown(action == "show") else frame:SetAttribute("state-" .. state, action) end
            return
        end
    end
end
C_QuestLog.GetMaxNumQuestsCanAccept = function() return 25 end
C_QuestLog.GetQuestTimers = function() return {} end
C_QuestLog.GetTrivialRange = function() return 12 end
IsPlayerSpell = falseValue
C_QuestLog.GetQuestTagInfo = noop

builtinFrames.SettingsPanel = "Frame"
function CreateScrollBoxLinearView()
    return { SetPadding = function(self, top, bottom) self.top, self.bottom = top, bottom end,
        SetPanExtent = function(self, step) self.step = step end }
end
ScrollUtil = {}
function ScrollUtil.InitScrollBoxWithScrollBar(box, bar, view)
    box:SetClipsChildren(true)
    function box:FullUpdate()
        if self.managedBar then bar:SetShown(self:GetVerticalScrollRange() > 0) end
    end
    function box:ScrollToBegin() self:SetVerticalScroll(0) end
end
function ScrollUtil.AddManagedScrollBarVisibilityBehavior(box, bar) box.managedBar = bar; box:FullUpdate() end
SOUNDKIT = { IG_CHARACTER_INFO_TAB = 841 }

NineSliceUtil = { ApplyLayoutByName = function(panel, layout) panel.layoutName = layout end }
Enum.CompressionMethod = { Deflate = 1 }
Enum.CompressionLevel = { Default = 0 }
CLOSE, OKAY, CANCEL = "Close", "Okay", "Cancel"
SETTINGS = "Settings"
