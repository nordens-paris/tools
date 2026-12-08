# DungeonLoot (addon)

**Version 1.1.1**

Registrerer alt, der dropper i en dungeon, for hele gruppen. Regner ud, hvad runnet var værd, og viser, hvad du og hver spiller tjente. Resultatet kan postes i party-chatten med ét klik.

<p align="center"><img src="docs/billeder/01-run.png" alt="Run-fanen for et Stratholme-run" width="520"></p>

| | |
| --- | --- |
| **Type** | Addon-mappe til `Interface\AddOns` |
| **Kræver** | WoW Forever |
| **Valgfrit** | [TSM](https://tradeskillmaster.com) og/eller Auctionator til auktionspriser. Uden dem regnes alt til vendor-pris. |
| **Sender noget?** | Kun når du selv trykker **Report** (eller slår automatisk rapport til). Skjulte addon-beskeder til guild og gruppe til versionstjek og deling af coin. Se [Hvad addon'et gør i spillet](#hvad-addonet-gør-i-spillet). |
| **Vedligeholdes af** | Darkfade |

- [Installation](#installation)
- [Kom i gang](#kom-i-gang)
- [Sådan regnes værdien](#sådan-regnes-værdien)
- [Vinduet](#vinduet)
- [Alerts og minivindue](#alerts-og-minivindue)
- [Kommandoer](#kommandoer)
- [Hvad addon'et gør i spillet](#hvad-addonet-gør-i-spillet)

---

## Installation

### 1. Hent addon'et

**Den nemme vej:** hent `DungeonLoot-1.1.1.zip` fra den nyeste [DungeonLoot-release](https://github.com/nordens-paris/tools/releases?q=dungeon-loot&expanded=true).

**Direkte fra koden** (hvis der ikke er en release endnu):
1. Gå til forsiden af [repoet](https://github.com/nordens-paris/tools) og tryk **Code → Download ZIP**.
2. Pak zip-filen ud. Mappen `DungeonLoot` ligger under `tools-main\addons\`.

### 2. Læg mappen i AddOns

1. Find din WoW Forever-mappe. Den ligger normalt her:
   `C:\Program Files (x86)\World of Warcraft\_forever_\Interface\AddOns\`
   (Kan du ikke finde den: åbn Battle.net, vælg WoW Forever, tryk på tandhjulet ved **Play** og vælg **Show in Explorer**.)
2. Kopiér mappen `DungeonLoot` ind i `AddOns`, så stien bliver:
   `...\Interface\AddOns\DungeonLoot\DungeonLoot.toc`
   Mappen må ikke ligge et niveau for dybt, fx `AddOns\DungeonLoot-1.1.1\DungeonLoot\`. Så finder spillet den ikke.

### 3. Start spillet

1. Genstart spillet, eller skriv `/reload`, hvis du allerede er logget ind.
2. Tjek på character select under **AddOns**, at **DungeonLoot** er slået til.
3. Når du logger ind, står der `DungeonLoot: v1.1.1 installed.` i chatten.

`## Interface: 16001` passer til WoW Forever. Viser addon'et sig som "out of date", så slå **Load out of date AddOns** til, eller ret tallet i `DungeonLoot.toc` til det, `/dump select(4, GetBuildInfo())` viser.

### Opdatering

Slet den gamle `DungeonLoot`-mappe i `AddOns` og kopiér den nye ind. Dine runs og indstillinger ligger i `WTF\...\SavedVariables\DungeonLoot.lua` og bliver ikke rørt. Er en guildmate på en nyere version end dig, siger addon'et det i chatten.

---

## Kom i gang

- Gå ind i en dungeon. Et run starter af sig selv og registrerer loot for alle i gruppen.
- `/dl` åbner vinduet. Det samme gør minimap-knappen.
- **Report** poster runnet i gruppens chat. Højreklik på **Report** for at vælge kanal. Rapporten starter med totalen og hver spillers andel, så hvem der lootede hvad, og slutter med de bedste drops (det største sidst, med en stjerne).
- `/dl test` lægger eksempel-loot ind, så du kan prøve det hele uden for en dungeon.
- Indstillinger ligger under **Options → AddOns → DungeonLoot**.

Et run **pauser**, når du går ud (død og run-back, en tur til vendor), og fortsætter, når du kommer ind igen. Det slutter, når dungeonen bliver resat, når du går ind i en anden instance, når du har været ude i mere end 15 minutter, eller når du trykker **Stop**. Logger du ud inde i en dungeon, og en alt i gruppen resetter den imens, slutter det gamle run, da du loggede ud, og et nyt starter, når du logger ind igen (alten skal have DungeonLoot slået til). **New run** starter et nyt run i hånden. Små raid-instances som UBRS tælles som dungeons.

## Sådan regnes værdien

| Item | Værdi |
| --- | --- |
| Bind on Pickup og quest-items | vendor-pris |
| Grå items | vendor-pris, tælles som "trash" |
| Bind on Equip / Bind on Use | auktionspris, hvis den er tydeligt over vendor-prisen, ellers vendor-pris |
| Trade goods uden binding (cloth, ore, herbs, recipes ...) | som BoE (kan slås fra) |

- **Auktionspris:** **Newest data** som standard, eller altid TSM (market value) eller altid Auctionator. Har den valgte addon ingen pris, bruges den anden. **Newest data** tager for hvert item den nyeste pris: TSM-data er så nye som de app-data, spillet sidst har indlæst (log ind eller `/reload`, når TSM-appen har opdateret), og en Auctionator-pris er så ny som den scan eller søgning, der sidst opdaterede itemet. Scan auktionshuset og tryk **Reprice**, så bruger de items, scannen så, Auctionators priser. Hold musen over et item for at se begge tider.
- **Random-suffix-gear** ("... of the Bear") har sin egen indstilling, TSM som standard. Den bruger kun den kilde: uden TSM (eller en TSM-pris) regnes itemet til vendor-pris.
- **Vendor først:** auktionsprisen bruges kun, når den er mere end 30 % over vendor-prisen. Auktionshusets 5 % trækkes fra som standard (kan slås fra).
- **Coin:** hver delt coin-andel krediteres alle i gruppen, der var tæt på dig, da den droppede. Bruger de også DungeonLoot, sender de deres præcise coin.
- Værdien låses, når itemet dropper. **Reprice** regner et run om med de nuværende priser.
- **Prisdata:** hold musen over **Reprice**, minimap-knappen eller et item for at se, hvor gamle TSM-data og den seneste Auctionator-scan er, eller skriv `/dl prices`. Under en dag er grøn, under tre dage gul, ældre rød. Auctionators almindelige scan (når du åbner auktionshuset) og dens **Full Scan** giver de samme priser, så begge tæller.
- **Disenchant-resultater:** shards, dust og essences tælles ikke med. I en dungeon kommer de fra nogen, der disenchanter et drop, som allerede er talt med (kan slås fra).

**Disenchanting:** er der en enchanter med i gruppen, så slå **Use disenchant value** til (Options, menuen i vinduet eller `/dl de`). Kræver TSM.
- Grønne, blå og lilla våben og armor regnes til TSM's disenchant-værdi, når den slår både vendor- og auktionsprisen (med samme vendor-margin). De får et lilla **DE**-mærke.
- Det gear går til enchanteren som mats, så værdien bliver som standard **delt ligeligt i gruppen**, uanset hvem der lootede det. Det tæller med i alles andel i stedet for i lootet hos den, der fik det.
- Slår du det til eller fra, regnes gearet i det aktuelle run om.

**Item-regler:** højreklik på et item i Run-fanen (eller `/dl rules`) for at sætte en fast regel for det: altid vendor, altid auktion, en fast pris, ignorér (tæller som 0), eller altid/aldrig alert.

## Vinduet

**Run:** alt, der er droppet i runnet, hvem der lootede det, og hvad det er værd (**AH** = auktionspris, **V** = vendor-pris). Hold musen over et item for at se, hvordan prisen er regnet. Øverst står den samlede værdi, din andel, guld i timen og dit **tempo** i forhold til dit gennemsnit i den dungeon. Titellinjen viser **instance-grænsen** (5 i timen): en instance tæller, fra du går ind, til en time efter du går ud eller logger ud, ligesom serveren regner. Hold musen over den eller skriv `/dl cap` for at se hver instance, og hvornår den bliver fri.

**Players:** hver spillers drops, loot-værdi, total (loot + coin) og guld i timen. Gruppestørrelsen er det største antal spillere, der var i dungeonen med dig på samme tid. Folk, der byttes ind eller ud undervejs, står med det, de fik, mens de var der.

<p align="center"><img src="docs/billeder/02-players.png" alt="Players-fanen" width="520"></p>

**History:** dine gemte runs. **Yours** er dit loot plus din coin. **Each/h** er runnets total i timen delt ligeligt på gruppen. Det er den fair måde at sammenligne runs med forskellig gruppestørrelse. Klik på et run for at åbne det. Højreklik for at reporte, reprice eller slette det.

<p align="center"><img src="docs/billeder/03-history.png" alt="History-fanen" width="520"></p>

**Stats:** for hver dungeon: antal runs, tid, dit guld pr. run og i timen, og guld i timen pr. spiller. Kan filtreres til **Session**, **Today**, **Week** eller **All**. Hold musen over en række for at se mere, fx hvor meget du fik i forhold til en ligelig deling.

<p align="center"><img src="docs/billeder/04-stats.png" alt="Stats-fanen" width="520"></p>

**Session:** en spilleaften. Den starter, når du logger ind, og fortsætter, hvis du har spillet inden for de sidste 2 timer. `/dl session` viser et resumé, og `/dl session report` poster det i gruppen.

## Alerts og minivindue

<p align="center"><img src="docs/billeder/05-mini-alerts.png" alt="Minivinduet og de to slags alerts" width="730"></p>

- **Big drop-alerts:** dine egne værdifulde drops får en stor guld-alert med epic loot-lyden. Når en anden får noget værdifuldt, kommer en lille grå alert med deres navn først og en stille ping, så du ikke tror, det var dig. `/dl alerts` viser begge, og `/dl movealerts` flytter dem.
- **Minivindue:** `/dl mini` slår et lille vindue til, der altid står fremme: runnets værdi, guld i timen, din andel, seneste drop, instance-grænsen og tempoet. Træk i det for at flytte det, klik for at åbne hovedvinduet, og højreklik for en menu.

## Kommandoer

| Kommando | Hvad den gør |
| --- | --- |
| `/dl` | åbner og lukker vinduet |
| `/dl start`, `/dl stop`, `/dl new` | starter, stopper eller deler et run |
| `/dl report [party\|raid\|say\|guild\|self]` | poster det viste run i chatten |
| `/dl reprice` | regner det viste run om med de nuværende priser |
| `/dl prices` | hvor gamle TSM-data og den seneste Auctionator-scan er |
| `/dl de` | disenchant-værdi til og fra |
| `/dl mini` | minivinduet til og fra |
| `/dl rules` | item-regler |
| `/dl cap` | instances, der tæller lige nu, og hvornår hver bliver fri (`/dl cap reset` nulstiller tælleren) |
| `/dl session [report\|new]` | resumé af spilleaftenen |
| `/dl who` | hvem i gruppen der har DungeonLoot |
| `/dl alerts`, `/dl movealerts` | viser eller flytter alerts |
| `/dl test` | lægger eksempel-loot ind |
| `/dl options` | åbner indstillingerne |
| `/dl changes` | hvad er nyt |
| `/dl clearhistory` | sletter alle gemte runs |

**Minimap-knappen:**
- **Venstreklik:** åbner og lukker vinduet.
- **Højreklik:** åbner indstillingerne.
- **Shift-klik:** reporter runnet.
- Hold musen over den for at se det aktuelle run.

Knappen virker også i Titan Panel og andre LDB-visninger.

## Hvad addon'et gør i spillet

- **Chat:** skriver kun i chatten, når du selv trykker **Report** eller bruger `/dl report` eller `/dl session report`. **Report automatically when a run ends** er slået fra som standard.
- **Skjulte addon-beskeder** (ses ikke i chatten), som går gennem spillets egen server:
  - **Versionstjek:** addon'et sender sit versionsnummer til guilden, når du logger ind, og til gruppen, når du joiner en. Slå det fra under **Group and guild → Tell me when a newer version is out**.
  - **Coin-deling:** under et run sender addon'et den coin, du lootede, til gruppen, så andre med DungeonLoot ser præcise tal. Slå det fra under **Share coin with DungeonLoot users in the group**.
- **Ingen automatik:** klikker ikke, trykker ikke på taster og automatiserer ingenting. Den læser kun loot- og coin-beskederne i chatten.
- **Ingen internet:** sender intet uden for spillet.
- **Gemte data:** runs, indstillinger og instance-loggen gemmes i `SavedVariables\DungeonLoot.lua` på din egen PC.

## Kendte begrænsninger

- **Loot langt væk:** spillet viser kun andre spilleres loot-beskeder, når de er tæt på dig. Loot, de samler op langt væk, fx mens du løber tilbage som ghost, kommer ikke med.
- **Kopier af samme dungeon:** WoW Forever giver ikke addons et id for den kopi, du er i. Instance-grænsen tæller derfor hver gang, du går ind (ligesom Nova Instance Tracker), og en reset opdages fra reset-beskeden, eller fra at du logger ind et andet sted i dungeonen, end hvor du loggede ud.
- **Coin for andre:** coin for spillere uden addon'et er et skøn ud fra, hvem der var tæt på dig. Med DungeonLoot er det præcist.

## Vedligeholdes af

Darkfade
