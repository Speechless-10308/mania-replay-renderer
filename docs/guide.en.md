Open osu!stable and osu!lazer mania replays in your browser, review the results and export videos using your own skin.

## Open an .osr replay

1. Press F2 on the osu!stable results screen or use the replay export action in the osu!lazer score menu. You can also choose **Download replay** from the score menu on the osu! website when that option is available.
2. Drop the `.osr` file on the home page or click the drop area to choose it. The renderer looks for a matching beatmap online. If it can't find one, choose **Import local beatmap** and select an `.osz` package or the original song folder. The replay file contains the play data. The matching beatmap provides the notes and music.
3. Once the preview opens, press play. Space pauses or resumes playback, and the left and right arrow keys skip five seconds.

### Why does the beatmap MD5 not match?

Open the beatmap in the osu! editor and choose **File → Open Song Folder** to find its folder under `Songs`. In the renderer, choose **Import local beatmap → Choose folder** and select that song folder. The renderer matches the original `.osu` file and loads the music and other assets beside it. [osu! editor menu](https://osu.ppy.sh/wiki/en/Client/Beatmap_editor/Menu)

> Re-exporting an `.osz` can change the contents of its `.osu` file and therefore its MD5. If the original beatmap was edited after recording, find a backup of that version or record a new replay on the current version.

## Use your own skin

Choose **Import skin** on the home page and select an `.osk`, a `.zip` or a skin folder containing `skin.ini`. Enable **Remember skin** to restore the skin the next time you open the site in the same browser.

If the skin includes an avatar component, the site uses the user ID from a lazer replay to try to load the osu! profile picture. You can also open **Replay and skin** on the left and choose **Choose replay avatar** to use a local image for the current replay.

## Export a replay as video

- Choose **Results** to see the score screen and switch between the recorded and recalculated results.
- Open the settings on the right of the preview and choose **Export video**. Set the resolution, frame rate and time range, and choose whether to include music, sound effects and the results screen. The dialog shows whether it will produce an MP4 or WebM based on the browser's available encoders.
- If your browser supports writing directly to disk, choose where to save the video before rendering. Otherwise, download it once rendering finishes.

## Report an issue

Choose **Report an issue** to open the GitHub issue form. From the replay preview, open **Diagnostics** near the top edge. Drag the title bar to move the window or use **Copy log** to include the log in your report.

## Data and privacy

Replay, beatmap and skin files are processed in your browser. Online beatmap lookup sends the beatmap MD5 or beatmap set ID to a mirror.
