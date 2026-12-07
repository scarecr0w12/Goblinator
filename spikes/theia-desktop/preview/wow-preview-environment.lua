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
DEFAULT_CHAT_FRAME = { AddMessage = function(_, message) print(message) end }
ChatFrame1 = DEFAULT_CHAT_FRAME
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
local function addonMetadata(value, key)
    local name = addonName(value)
    return type(name) == "string" and (manifests[name:lower()] or {})[key:lower()] or nil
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
