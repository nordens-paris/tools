# Install Parse Mirror on your own pc

This guide is for everyone, no technical know-how needed. It takes about 10 minutes the first time, most of it
waiting. You need a Windows 10 or 11 pc and an internet connection.

**Don't want to install anything?** Use the website instead: **https://parse-mirror.onrender.com**. It does the
same, but it's shared by everyone, so it can be slow, and it pauses when nobody has used it for a while (the first
page then takes about a minute). Your own copy is faster and runs the sims on your own pc.

## What you'll do

1. Download Parse Mirror and unzip it.
2. Start it. The first time it asks for two things from Warcraft Logs, which are free: a **key** and a **client**.
   They let Parse Mirror read logs on your behalf. This guide shows how to get both.
3. That's it. After that, starting it takes a few seconds.

## Before you start: a Warcraft Logs account

The key and the client come from your own Warcraft Logs account.

1. Go to **https://forever.warcraftlogs.com**.
2. Sign in at the top right. If you don't have an account, create one there. It's free.

Stay signed in on that website: Parse Mirror opens the right pages there for you later.

## Step 1: Download and unzip

1. Go to the newest release: **https://github.com/nordens-paris/tools/releases?q=parse-mirror&expanded=true**
2. Under **Assets** at the bottom of the newest Parse Mirror release, click **parse-mirror-windows.zip**. It downloads
   to your Downloads folder.
3. Open the Downloads folder, right-click **parse-mirror-windows.zip** and choose **Extract All…**, then
   **Extract**. Pick another place first if you like (for example your Documents folder). You get a folder called
   **Parse Mirror**.

Don't run it from inside the zip file: unzip it first.

## Step 2: Start it

Open the **Parse Mirror** folder and double-click **Start Parse Mirror**.

A black window opens. That's Parse Mirror talking to you: read what it says and answer there.

**If Windows shows "Windows protected your PC":** click **More info**, then **Run anyway**. Windows shows this for
files downloaded from the internet that it doesn't know.

### Node.js (only if it's missing)

Parse Mirror runs on a free program called Node.js. If your pc doesn't have it, the window asks:
*"Install it now? Windows may ask for permission. (Y/n)"*

1. Press **Enter** (that means yes).
2. If Windows asks *"Do you want to allow this app to make changes to your device?"*, click **Yes**.
3. Wait until it's done. It continues by itself.

If that doesn't work, the Node.js website opens: click the big **LTS** download button, install it with all the
default choices, and double-click **Start Parse Mirror** again.

### Your Warcraft Logs key

Next the window asks for your key, and the page where you get it opens in your browser
(**https://forever.warcraftlogs.com/profile**). On that page:

1. Scroll down to the section called **Web API**.
2. Under **V1 Client Name**, type a name, for example `Parse Mirror`.
3. Press **Save**.
4. A **V1 Client Key** appears: a long line of 32 letters and digits. Select all of it and copy it (Ctrl+C).
5. Go back to the black window, **right-click** in it to paste the key, and press **Enter**.

The window says *"The key is saved on this pc."* If it says the key doesn't look right, copy it again: make sure
you got all 32 characters and no spaces.

### Your Warcraft Logs client

Then the window asks for a client, and its page opens (**https://forever.warcraftlogs.com/api/clients/**). The
client gives Parse Mirror the Top 10 and the parses. On that page:

1. Press **Create Client**.
2. Under **Name**, type a name, for example `Parse Mirror`.
3. Under **Redirect URLs**, type `http://localhost`
4. Leave **Public Client** unticked.
5. Press **Create**.
6. You now see a **Client ID** (36 letters, digits and dashes) and a **Client Secret**. Copy the **Client ID**,
   right-click in the black window to paste it, and press **Enter**.
7. Copy the **Client Secret**, paste it into the black window the same way, and press **Enter**.

The window checks them with Warcraft Logs and says *"The client works and is saved on this pc."* If it says
Warcraft Logs didn't accept them, copy them again: the ID and the Secret are easy to mix up.

**Want to skip this?** Press **Enter** without pasting anything. Parse Mirror then compares you with other logs and
with the sim of your own setup, but not with the Top 10.

### The first start

The first time, the window says *"Installing (the first time takes a few minutes)..."* and then
*"Building the page..."*. Let it work. When it says **"Parse Mirror is running at http://localhost:5174"**,
the page opens in your browser.

If Windows Firewall asks about Node.js, you can press **Cancel**: Parse Mirror only needs your own pc.

## Every time after that

1. Double-click **Start Parse Mirror**. The page opens after a few seconds.
2. **Keep the black window open** while you use Parse Mirror. You can minimize it.
3. When you're done, close the black window.

Paste a Warcraft Logs link on the page and press **Analyze**. The [user guide](../README.md#user-guide) explains
what you see.

Tip: to start it from your desktop, right-click **Start Parse Mirror** → **Send to** → **Desktop (create
shortcut)**. On Windows 11, choose **Show more options** first.

## Updating

When a new version comes out, close the black window and double-click **Update Parse Mirror** in the same folder.
It downloads the new version and keeps your key and client, so you aren't asked again. Then start Parse Mirror as
usual. If it says you already have the newest version, there's nothing to do.

The number at the bottom of the page shows which version you have.

## If something goes wrong

- **The page says "This site can't be reached":** the black window isn't running. Double-click **Start Parse
  Mirror** again.
- **"Parse Mirror stopped. Is it already running in another window?"**: it's already running. Look for another
  black window on the taskbar, or just open **http://localhost:5174** in your browser.
- **"The install failed"**: check the internet connection and double-click **Start Parse Mirror** again.
- **No Top 10 on the page:** you skipped the client, or it stopped working. Change it as below.
- **A log won't load:** check that the link is a WoW Forever log from **forever.warcraftlogs.com**, and that the
  log isn't private.

### Changing your key or client

Your key and client are saved in two places, so they survive an update. To be asked for them again:

1. Close the black window.
2. In the **Parse Mirror** folder, open the **app** folder and delete the file called **.env**.
3. Press the **Windows key + R**, type `%APPDATA%\ParseMirror` and press **Enter**. Delete the file called **.env**
   in the folder that opens.
4. Double-click **Start Parse Mirror**. It asks for the key and the client again.

To get a new client, press **Create Client** again on **https://forever.warcraftlogs.com/api/clients/**.

## Is it safe?

- Parse Mirror only **reads** logs from Warcraft Logs. It never touches the game: nothing clicks, types or runs
  anything in WoW.
- Your key and client stay on your pc. They're only sent to Warcraft Logs, to fetch logs.
- Don't share your key or Client Secret with anyone. If you think someone has them, make a new key (press **Save**
  under Web API again) or a new client on Warcraft Logs, and change them as above.
- Parse Mirror is open source: everything it does is in
  **https://github.com/nordens-paris/tools/tree/main/tools/parse-mirror**.

## Removing it

Delete the **Parse Mirror** folder, and the folder `%APPDATA%\ParseMirror` (Windows key + R, type it, Enter).
Node.js stays installed; you can remove it under **Settings → Apps** if nothing else uses it.
