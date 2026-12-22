<!-- header:start -->
<p align="center"><img src=".github/assets/banner-uk.png" alt="Поріг: Маршрут кур’єра до самих дверей, з кодом домофона" width="100%"></p>

<p align="center">Android, перша версія на підході · безкоштовно · MIT<br>
<a href="README.md">English</a> · <a href="README.ru.md">Русский</a> · <b>Українська</b></p>
<!-- header:end -->

**Поріг** збирає маршрут кур'єра на один екран: адреси на карті, найкоротший порядок об'їзду, навігація до дверей і код домофона великими цифрами, коли ви вже під під'їздом.

Поріг знає графіки відключень світла з [«Коли Є»](https://github.com/vkardin/koly), тож до кожної адреси показує, чи буде там світло, коли ви приїдете. Якщо не буде, ви знатимете заздалегідь, що ліфт і домофон можуть не працювати.

## Завантажити

Перша версія для Android на підході, вона з'явиться в [релізах](https://github.com/vkardin/porih/releases). Далі застосунок оновлюється сам.

## Що вміє

- **Додає адреси як зручно.** Пошук, вставлений список з чату чи «Поділитися» з застосунку доставки. Під'їзд, поверх, квартиру й код Поріг витягує з тексту сам.
- **Будує порядок.** Одна кнопка складає найкоротший об'їзд, а порядок можна змінити вручну.
- **Веде до дверей.** Своя навігація вулицями з підказками поворотів, для пішки, велосипеда чи авто. Коли ви на місці, на екрані код, під'їзд і квартира.
- **Пам'ятає під'їзди.** Код і нотатки до будинку зберігаються й підставляються наступного разу.
- **Рахує час.** Коли будете на кожній точці і коли закінчите, з урахуванням хвилин на передачу.

## Як влаштовано

Інтерфейс, пошук адрес, маршрути й навігація написані на JavaScript і лежать у `web/`. Android-застосунок (`android/`) показує їх і додає те, чого сторінка не вміє: «Поділитися», утримання екрана, вібрацію, оновлення. Будинки, вулиці й графіки беруться з відкритих даних «Коли Є».

```
npm test                          # перевірки ядра
cd android && ./gradlew assembleDebug
```

## Зворотний зв’язок і підтримка

- Помилки та ідеї: [GitHub Issues](https://github.com/vkardin/porih/issues)
- Програма безкоштовна. Якщо вона вам допомагає, її можна підтримати на [Ko-fi](https://ko-fi.com/vkardin) або [Donatello](https://donatello.to/vkardin). Зірка тут теж допомагає.

## Ліцензія

[MIT](LICENSE) © vkardin

<!-- project-family:start -->
## Інші програми

<p><a href="https://vkardin.github.io/video-glow/uk/"><img align="top" width="33.33%" src="https://raw.githubusercontent.com/vkardin/vkardin/main/assets/readme/tile-video-glow-uk.svg" alt="Video Glow: М’яке світло навколо відео в колір кадру"></a><a href="https://vkardin.github.io/leveler/uk/"><img align="top" width="33.33%" src="https://raw.githubusercontent.com/vkardin/vkardin/main/assets/readme/tile-leveler-uk.svg" alt="Leveler: Діалоги чути, вибухи не глушать"></a><a href="https://vkardin.github.io/snapt/uk/"><img align="top" width="33.33%" src="https://raw.githubusercontent.com/vkardin/vkardin/main/assets/readme/tile-snapt-uk.svg" alt="Snapt: Скриншот однією клавішею, стрілки одразу поверх"></a><a href="https://vkardin.github.io/video-drift/uk/"><img align="top" width="33.33%" src="https://raw.githubusercontent.com/vkardin/vkardin/main/assets/readme/tile-video-drift-uk.svg" alt="Video Drift: Відео у віконці поверх усього іншого"></a><a href="https://vkardin.github.io/koly/uk/"><img align="top" width="33.33%" src="https://raw.githubusercontent.com/vkardin/vkardin/main/assets/readme/tile-koly-uk.svg" alt="Коли Є: Коли вимкнуть і коли ввімкнуть світло"></a><a href="https://vkardin.github.io/blackoutmode/uk/"><img align="top" width="33.33%" src="https://raw.githubusercontent.com/vkardin/vkardin/main/assets/readme/tile-blackoutmode-uk.svg" alt="BlackoutMode: Ноутбук доживає до кінця відключення"></a><a href="https://vkardin.github.io/tukk/uk/"><img align="top" width="33.33%" src="https://raw.githubusercontent.com/vkardin/vkardin/main/assets/readme/tile-tukk-uk.svg" alt="Tukk: Струснув телефон, засвітився ліхтарик"></a><a href="https://vkardin.github.io/klokko/uk/"><img align="top" width="33.33%" src="https://raw.githubusercontent.com/vkardin/vkardin/main/assets/readme/tile-klokko-uk.svg" alt="Klokko: Спокійний годинник, поки телефон заряджається"></a><a href="https://vkardin.github.io/uni-homebot/uk/"><img align="top" width="33.33%" src="https://raw.githubusercontent.com/vkardin/vkardin/main/assets/readme/tile-uni-homebot-uk.svg" alt="UNI: Домашній сервер відповідає в Telegram"></a></p>

<p align="center"><a href="https://vkardin.github.io/uk/">Усі програми</a> · <a href="https://github.com/vkardin">github.com/vkardin</a></p>
<!-- project-family:end -->
