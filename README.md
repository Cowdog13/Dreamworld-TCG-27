# Dreamworld

An online card game made with Godot 4.8. So far, two players can create accounts,
find each other through matchmaking and sit down at the same empty table.

## Run it on your computer

You need [Godot 4.8](https://godotengine.org/download) (the standard version) and
[Docker Desktop](https://www.docker.com/products/docker-desktop/).

1. Start the server from this folder. The first start downloads it.

       docker compose -f server/docker-compose.yml up -d

2. Open `project.godot` in Godot.
3. To get two players, choose **Debug > Customize Run Instances**, turn on
   **Enable Multiple Instances** and set the count to 2.
4. Press **F5**. In each window, create a different account (any email-shaped text
   works, such as `ann@example.com`), then press **Find match** in both.

Stop the server with `docker compose -f server/docker-compose.yml down`. Accounts are
kept; add `-v` to that command to erase them.

To play from a second computer on the same network, start the game there with
`-- --server=<address of the computer running the server>`.

Accounts can be viewed in Nakama's admin console at http://localhost:7351
(user `admin`, password `password`).

## What is where

| Folder | Contents |
| --- | --- |
| `net/net.gd` | The only script that talks to the server: accounts, matchmaking, messages |
| `ui/` | The sign-in, lobby and match screens |
| `server/` | The Nakama game server and its database, for local use |
| `tests/` | `GODOT=/path/to/godot tests/two_players.sh` plays both sides automatically |
| `addons/` | Nakama's Godot client, version 3.4.0, unmodified |

## Before this goes online

- The server keys and passwords are development defaults. Replace all of them.
- Use HTTPS (`dreamworld/server/scheme` in the project settings), since players send passwords.
- Players' games currently exchange messages through the server without it checking them.
  Dealing, hidden hands and rules should run on the server so that players can't cheat.
- Emails are not verified and there is no password reset yet.
