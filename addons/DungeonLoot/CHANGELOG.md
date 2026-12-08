# Changelog

## 1.1.1

- **Newest data:** nyt valg under "Auction price from" og den nye standard (også når du opdaterer). For hvert item tages den nyeste pris, på minuttet: tiden for TSM's app-data mod den scan eller søgning, der sidst opdaterede itemet i Auctionator. Item-tooltips viser begge tider.
- **Instance-grænsen regner som serveren:** en instance tæller nu, til en time efter du går ud (eller logger ud), ikke en time efter du gik ind, og hver gang du går ind, tæller med det samme, ligesom i Nova Instance Tracker. Tooltippet og `/dl cap` viser hver instance, og hvornår den bliver fri. Grænsen afhænger ikke længere af, om et run trackes.
- **Ingen spam om "fresh copy":** WoW Forever giver hver spell-cast sit eget id, og det blev forvekslet med en ny kopi af dungeonen. Runs, der blev delt af den fejl, sættes sammen igen én gang.
- **Reset, mens du er logget ud:** resetter en alt i gruppen dungeonen, mens du er logget ud inde i den, slutter det gamle run, da du loggede ud, og et nyt starter, når du logger ind. Alten skal have DungeonLoot slået til, for den ser reset-beskeden og gemmer den for hele kontoen. Ellers opdages det fra, at serveren sætter dig ved indgangen til den nye kopi.

## 1.1.0

- **Disenchant-værdi (valgfri):** med en enchanter i gruppen regnes våben og armor til TSM's disenchant-værdi, når den slår vendor- og auktionsprisen. Som standard deles værdien ligeligt i gruppen. Slås til i Options, menuen i vinduet eller med `/dl de`.
- **Disenchant-resultater:** shards, dust, essences og Nexus Crystals tælles ikke længere som loot, fordi de kommer fra et drop, der allerede er talt med. De fjernes én gang fra gemte runs.
- **Random-suffix-gear:** bruger nu TSM market value som standard, og vendor-prisen, når TSM ikke har en pris. Stod du på den gamle standard (Auctionator), flyttes du til TSM.
- **Auktionshusets 5 %:** trækkes nu fra auktionspriser som standard.
- **Prisdata:** hvor gamle TSM-data og den seneste Auctionator-scan er, står på Reprice-knappen, i minimap-tooltippet og i item-tooltips, og med `/dl prices`.
- **Pænere rapport:** første linje giver totalen og hver spillers andel, næste linje hvem der lootede hvad (med den delte coin som ét beløb), og de bedste drops kommer sidst med det største markeret med en stjerne. Beløb fra 10g og op rundes til hele guld.
- **Instance-grænsen:** en reset lige efter, du er gået ud, bliver ikke længere overset, instance-navne matches løsere, og en ny kopi dateres fra, da du gik ind.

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
