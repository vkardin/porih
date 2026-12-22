<!-- header:start -->
<p align="center"><img src=".github/assets/banner-en.png" alt="Поріг: A courier’s route right to the door, with the intercom code" width="100%"></p>

<p align="center">
<a href="https://github.com/vkardin/porih/releases/latest"><img src="https://raw.githubusercontent.com/vkardin/vkardin/main/assets/readme/button-porih-download-en.svg" height="46" alt="Download"></a>
<a href="https://vkardin.github.io/porih/"><img src="https://raw.githubusercontent.com/vkardin/vkardin/main/assets/readme/button-porih-site-en.svg" height="46" alt="Website"></a>
</p>

<p align="center">Android 8 and newer · free · MIT<br>
<b>English</b> · <a href="README.ru.md">Русский</a> · <a href="README.uk.md">Українська</a></p>
<!-- header:end -->

**Поріг** (Porih, Ukrainian for “doorstep”) leads a courier from a list of addresses right to the door: buildings with numbers and entrances on the map, the order of stops, spoken navigation, and the door code in large digits once you are at the entrance.

It knows the power outage schedules from [Коли Є](https://github.com/vkardin/koly): every building on the map is coloured by its power, and every address shows whether the power will be on when you arrive.

## Download

[Latest release](https://github.com/vkardin/porih/releases/latest): the `porih-….apk` file, Android 8 and newer. Android may warn about an app from outside the store, allow the installation. After that the app updates itself while it is closed. You can also check for an update in the settings.

## What it does

- **Shows the buildings.** Numbers, entrances with flats, shops, pharmacies and traffic lights. Eight colour styles of the map, with 3D buildings if you like. Tap a building for its address, power schedule, entrances and code.
- **Finds the entrance by the flat.** From OpenStreetMap; where it knows nothing, Поріг works it out from the shape of the building and writes “≈”. Deliveries correct the base, and “Walk the entrances” covers a building in a minute. A missing entrance, barrier or path can be added on the map.
- **Takes addresses as they come.** Search, a list from a chat, a screenshot of an order, voice or a share. Entrance, floor, flat, code, phone, sum and “by 14:30” are picked out of the text.
- **Arranges the stops sensibly.** Streets, deadlines, urgent orders, pick-ups and the hours without power all count.
- **Speaks, also in the background.** By bike, on foot or by car. The next turn stays in a notification while another app is open.
- **Goes on without GPS.** It follows the route by your speed, and you can point at your place. In an air raid it warns you and shows shelters.
- **Helps at the door.** The code, the flat, the change, ready messages, a photo, “Not delivered” with a reason.
- **Counts the shift.** Deliveries, tips, cash, kilometres, time and history by day.
- **Works offline.** A whole town can be saved on the phone.

## How it works

The interface, address search, routes and navigation are written in JavaScript and live in `web/`. The Android app (`android/`) shows them and adds what a page cannot do: navigation in the background, voice, the widget, photos and updates. Buildings and schedules come from the open data of Коли Є. Streets, entrances and places are gathered from OpenStreetMap once a month (`data/`).

The route, codes, notes, phones and money stay on the phone. Only the entrances (place, number, flats), barriers and paths you add can become shared (`tools/base/`). You can turn that off in the settings.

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
