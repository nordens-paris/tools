-- DungeonLoot: in-game changelog (/dl changes). Newest first; keep CHANGELOG.md in step.
local _, ns = ...

ns.CHANGES = {
	{
		version = "1.1.1",
		notes = {
			"Auction prices now come from the newest data by default: per item, Auctionator or TSM, whichever price is more recent. Scan, then Reprice.",
			"Instance cap matches the server: an instance counts until an hour after you leave it. Hover the counter or type /dl cap for each instance and when it frees up.",
			"No more \"fresh copy\" chat spam when using abilities. Runs split by it are joined again.",
			"An alt in your group resetting the dungeon while you're logged out inside now starts a new run when you log back in (the alt needs DungeonLoot enabled).",
		},
	},
	{
		version = "1.1.0",
		notes = {
			"Disenchant value (optional, needs TSM): with an enchanter in the group, gear is worth its disenchant value when that is higher, split evenly over the group. Options, the window menu, or /dl de.",
			"Random-suffix gear now uses TSM market value by default, and vendor price without TSM.",
			"See how old the TSM data and the last Auctionator scan are: hover Reprice, the minimap button or an item, or type /dl prices.",
			"Shards, dust and essences are no longer counted: they come from disenchanting a drop that was already counted. Removed from saved runs once.",
			"Tidier party report: total and each player's share first, best drops last with the biggest starred.",
			"The auction house's 5% cut is now taken off auction prices by default.",
			"Instance cap: a reset right after zoning out is no longer missed.",
		},
	},
	{
		version = "1.0.0",
		notes = {
			"First guild release.",
			"Records every drop in dungeon runs for the whole group and values it: BoP at vendor, tradeable items at their TSM or Auctionator price when it clearly beats vendor.",
			"Players tab, History and Stats with your gold and each player's even share, per run and per hour.",
			"Instance cap tracker (5 new instances an hour) and pace against your average for the dungeon.",
			"Group size counts who was actually in the dungeon with you, and coin is credited to whoever was nearby.",
			"Group sync: DungeonLoot users in a group share their coin, so it's exact. Version check in guild and group (/dl who).",
			"Session summary: the Session filter in Stats, /dl session, and right-click Report to post it.",
			"Item rules: right-click an item to fix its price, ignore it, or always/never alert for it.",
			"Big drop alerts that look and sound different for your loot and other players' loot.",
			"Mini window, minimap button and party report.",
		},
	},
}

function ns.ShowChanges()
	ns.Print("what's new:")
	for i, entry in ipairs(ns.CHANGES) do
		if i > 2 then break end
		print(string.format("  |cff33d6c4v%s|r", entry.version))
		for _, note in ipairs(entry.notes) do print("   - " .. note) end
	end
end
