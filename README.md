# Where Order Holds · 存序无终

A 2D tower defense game about holding back the inevitable. Build modular towers, defend the Order Anchor, and hold the line against an endless tide of entropy.

## Play · T11.6.8

Download the repository ZIP and extract it first. No GitHub login is needed to play.

- **Single file:** open [存序无终-T11.6.8.html](game/dist/T11/存序无终-T11.6.8.html) in a browser. Changes stay in browser storage.
- **Directory edition (Windows, Node.js 20+):** open [the release folder](game/dist/T11/T11.6.8) and double-click **启动游戏.cmd**. Keep the launcher open while playing.

目录版和单文件均包含作者发布时保存的正式关卡、地图与属性。目录版将作者后续编辑写入本地正式数据文件，与个人存档分开。首次进入为玩家身份。开发者可从设置解锁；这不是对用户自行修改离线副本的限制。

## Build

From the **game** directory, install dependencies with **pnpm install --frozen-lockfile**, then use **pnpm dev**, **pnpm test**, or **pnpm build**. Both editions are archived in **game/dist/T11/**. When changing a previously released build, bump the version before rebuilding.
