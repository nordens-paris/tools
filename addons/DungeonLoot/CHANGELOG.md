# Changelog

## 1.0.0

Første udgave til guilden.

- **Loot og coin:** registrerer alt loot i dungeon-runs for hele gruppen plus din coin. Små raid-instances som UBRS tælles som dungeons, og en resat dungeon opdages automatisk.
- **Værdier:** BoP regnes til vendor-pris. Items, der kan sælges, regnes til TSM- eller Auctionator-prisen, når den er tydeligt over vendor-prisen. Random-suffix-gear bruger Auctionator.
- **Vinduet:** fanerne Run, Players, History og Stats med dit guld og hver spillers andel, pr. run og i timen.
- **Gruppestørrelse:** tæller dem, der rent faktisk var i dungeonen med dig. Coin krediteres dem, der var tæt på, da den droppede.
- **Gruppe-sync:** DungeonLoot-brugere i en gruppe deler deres coin, så den er præcis. Versionstjek i guild og gruppe (`/dl who`).
- **Instance-grænse og tempo:** tæller nye instances (5 i timen) og sammenligner runnet med dit gennemsnit i dungeonen.
- **Session:** resumé af spilleaftenen (`/dl session`).
- **Item-regler:** fast pris, ignorér, eller altid/aldrig alert for et item.
- **Big drop-alerts:** ser forskellige ud og lyder forskelligt for dit eget loot og andres.
- **Øvrigt:** minivindue, minimap/LDB-knap og party-rapport.
