<!-- header:start -->
<p align="center"><img src=".github/assets/banner-en.png" alt="Поріг: A courier’s route right to the door, with the intercom code" width="100%"></p>

<p align="center">
<a href="https://github.com/vkardin/porih/releases/latest"><img src="https://raw.githubusercontent.com/vkardin/vkardin/main/assets/readme/button-porih-download-en.svg" height="46" alt="Download"></a>
<a href="https://vkardin.github.io/porih/"><img src="https://raw.githubusercontent.com/vkardin/vkardin/main/assets/readme/button-porih-site-en.svg" height="46" alt="Website"></a>
</p>

<p align="center">Android 8 and newer · free · MIT<br>
<b>English</b> · <a href="README.ru.md">Русский</a> · <a href="README.uk.md">Українська</a></p>
<!-- header:end -->

**Поріг** (Porih, Ukrainian for *"doorstep"*) puts a courier's route on one screen: the addresses on a map, the shortest order of stops, navigation to the door and the intercom code in large digits once you are at the entrance.

It knows the power outage schedules from [Коли Є](https://github.com/vkardin/koly), so every address shows whether the power will be on when you arrive. If it will not, you know in advance that the lift and the intercom may not work.

## Download

[Latest release](https://github.com/vkardin/porih/releases/latest): the `porih-….apk` file, Android 8 and newer. Android may warn about an app from outside the store, allow the installation. After that the app updates itself.

## What it does

- **Takes addresses the way you have them.** Search, a list pasted from a chat, or Share from a delivery app. The entrance, floor, flat and code are picked out of the text for you.
- **Builds the order.** One button finds the shortest round along the streets, and you can change the order by hand.
- **Leads to the door.** Its own street navigation with turn prompts, on foot, by bike or by car. Once you are there, the screen shows the code, the entrance and the flat.
- **Remembers entrances.** The code and notes for a building are saved and filled in next time.
- **Counts the time.** When you will be at every stop and when you will finish, including the minutes for handing over.
- **Works with one hand and without a connection.** The buttons are at the bottom and any step can be undone. Streets, buildings and schedules you have opened stay on the phone.

## How it works

The interface, address search, routes and navigation are written in JavaScript and live in `web/`. The Android app (`android/`) shows them and adds what a page cannot do: Share, keeping the screen on, vibration and updates. Buildings, streets and schedules come from the open data of Коли Є.

```
npm test                          # checks of the core
cd android && ./gradlew assembleDebug
```

## Feedback and support

- Bugs and ideas: [GitHub Issues](https://github.com/vkardin/porih/issues)
- The program is free. If it helps you, you can support it on [Ko-fi](https://ko-fi.com/vkardin) or [Donatello](https://donatello.to/vkardin). A star here helps too.

## License

[MIT](LICENSE) © vkardin

<!-- project-family:start -->
## More programs

<p><a href="https://vkardin.github.io/video-glow/"><img align="top" width="33.33%" src="https://raw.githubusercontent.com/vkardin/vkardin/main/assets/readme/tile-video-glow-en.svg" alt="Video Glow: Soft light around the video, in the colours of the picture"></a><a href="https://vkardin.github.io/leveler/"><img align="top" width="33.33%" src="https://raw.githubusercontent.com/vkardin/vkardin/main/assets/readme/tile-leveler-en.svg" alt="Leveler: You hear the dialogue, explosions don’t blast"></a><a href="https://vkardin.github.io/snapt/"><img align="top" width="33.33%" src="https://raw.githubusercontent.com/vkardin/vkardin/main/assets/readme/tile-snapt-en.svg" alt="Snapt: A screenshot in one key, arrows right on top"></a><a href="https://vkardin.github.io/video-drift/"><img align="top" width="33.33%" src="https://raw.githubusercontent.com/vkardin/vkardin/main/assets/readme/tile-video-drift-en.svg" alt="Video Drift: Video in a small window above everything else"></a><a href="https://vkardin.github.io/koly/"><img align="top" width="33.33%" src="https://raw.githubusercontent.com/vkardin/vkardin/main/assets/readme/tile-koly-en.svg" alt="Коли Є: When the power goes off, and when it is back"></a><a href="https://vkardin.github.io/blackoutmode/"><img align="top" width="33.33%" src="https://raw.githubusercontent.com/vkardin/vkardin/main/assets/readme/tile-blackoutmode-en.svg" alt="BlackoutMode: Your laptop lasts until the power is back"></a><a href="https://vkardin.github.io/tukk/"><img align="top" width="33.33%" src="https://raw.githubusercontent.com/vkardin/vkardin/main/assets/readme/tile-tukk-en.svg" alt="Tukk: Shake the phone, the flashlight is on"></a><a href="https://vkardin.github.io/klokko/"><img align="top" width="33.33%" src="https://raw.githubusercontent.com/vkardin/vkardin/main/assets/readme/tile-klokko-en.svg" alt="Klokko: A calm clock while your phone charges"></a><a href="https://vkardin.github.io/uni-homebot/"><img align="top" width="33.33%" src="https://raw.githubusercontent.com/vkardin/vkardin/main/assets/readme/tile-uni-homebot-en.svg" alt="UNI: Your home server answers in Telegram"></a></p>

<p align="center"><a href="https://vkardin.github.io/">All programs</a> · <a href="https://github.com/vkardin">github.com/vkardin</a></p>
<!-- project-family:end -->
