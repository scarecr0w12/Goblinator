local _, addon = ...
addon.projectName = "StudioFixture"

local function showDetails(self)
    self:SetText("Details opened")
end

StudioFixture.Details:SetScript("OnClick", showDetails)
