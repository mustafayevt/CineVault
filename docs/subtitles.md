# Subtitle downloads

The desktop app can look for a separate SRT file for a movie or an episode. This is optional. Browsing the library and checking for missing subtitles do not contact OpenSubtitles.com.

## Find the right track

1. Open **Library health → Missing subtitles** to review titles with no known subtitle tracks. A series is included when any episode lacks subtitles. Open the movie or episode you want to check. A track in another language can still count as a subtitle in Library health.
2. Open **Find subtitles**. Review the embedded tracks and separate files. If you need to connect an account, use **Settings → Providers** and enter your personal OpenSubtitles.com API key, username and password.
3. Choose a language. Use **Forced dialogue** for a track that translates selected dialogue or **Hearing impaired** for captions that can include sound cues. These choices are separate from your interface language and metadata settings.
4. Select **Search OpenSubtitles.com**. Video fingerprint matches come first. Within each group, CineVault favors a release name matching your filename. Check the release name, especially when a movie has several cuts. Confirm the proposed filename before choosing **Download**. Only download material you have permission to use.

## Privacy and storage

The desktop app stores the account in the system credential store. **Disconnect** removes the saved credentials. Browser clients cannot use the provider commands.

A manual search sends the language, selected flags, available title identifiers or search text, episode numbers when applicable, and a video fingerprint when available. CineVault computes that fingerprint locally. The video stays on your drive. A download uses your provider quota.

## Troubleshooting

- The video must be available to CineVault in a writable library folder. Split titles and ISO images are unsupported for downloads.
- The file must be a valid UTF-8 SRT of up to 4 MiB. The app derives the name from the video, language and subtitle flags. It never replaces a file that already exists.
- If the video moved or the results expired, refresh the folder and search again. If the subtitle was saved but the track list did not refresh, scan the folder before trying another download.
- Library backups do not contain the actual subtitle files. Include them in your media backups.
