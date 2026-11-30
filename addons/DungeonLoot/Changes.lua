-- DungeonLoot: in-game changelog (/dl changes). Newest first; keep CHANGELOG.md in step.
local _, ns = ...

ns.CHANGES = {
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
