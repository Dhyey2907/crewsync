# CrewSync website

Eight plain pages, written ahead of time so they can be read before any script runs. No cookies, no tracking.

- `npm run dev -w @crewsync/website`: work on it (http://localhost:5290)
- `npm run build -w @crewsync/website`: writes the finished site to `website/dist`. Set `SITE_URL=https://…` first when it has an address, for link previews and the sitemap.
- `npm run preview -w @crewsync/website`: look at the finished site (http://localhost:5291)

## The preview of the app

`demo/` is the real app (`apps/desktop/src`) running in a page, with a pretend laptop behind it: made-up files, a room that lives in memory, and a script that plays Ben. It is built into `dist/preview`. Nothing is connected or saved. Claude Code in it is a script too, starts only when someone presses Start Claude Code, and says that it is a demo.

When the app gets a new call to its laptop side, `npm run typecheck -w @crewsync/website` names what `demo/bridge.ts` is missing.

After a release, change `RELEASED` in `src/data/site.ts`: the download links follow, and "Coming in" labels go away by themselves. Features, questions and versions are in `src/data`. After changing `src/theme/site.ts`, run `npm run theme`.
