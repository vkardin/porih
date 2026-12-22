<!-- header:start -->
<p align="center"><img src=".github/assets/banner-uk.png" alt="Поріг: Маршрут кур’єра до самих дверей, з кодом домофона" width="100%"></p>

<p align="center">
<a href="https://github.com/vkardin/porih/releases/latest"><img src="https://raw.githubusercontent.com/vkardin/vkardin/main/assets/readme/button-porih-download-uk.svg" height="46" alt="Завантажити"></a>
<a href="https://vkardin.github.io/porih/uk/"><img src="https://raw.githubusercontent.com/vkardin/vkardin/main/assets/readme/button-porih-site-uk.svg" height="46" alt="Сайт"></a>
</p>

<p align="center">Android 8 і новіші · безкоштовно · MIT<br>
<a href="README.md">English</a> · <a href="README.ru.md">Русский</a> · <b>Українська</b></p>
<!-- header:end -->

**Поріг** веде кур'єра від списку адрес до самих дверей: будинки з номерами й під'їздами на карті, порядок об'їзду, навігація голосом і код домофона великими цифрами, коли ви вже під під'їздом.

Поріг знає графіки відключень світла з [«Коли Є»](https://github.com/vkardin/koly): кожен будинок на карті має колір за світлом, а біля кожної адреси видно, чи буде там світло, коли ви приїдете.

## Завантажити

[Останній реліз](https://github.com/vkardin/porih/releases/latest): файл `porih-….apk`, Android 8 і новіші. Android може попередити про застосунок не з магазину, дозвольте встановлення. Далі застосунок оновлюється сам, поки закритий. Перевірити оновлення вручну можна в налаштуваннях.

## Що вміє

- **Показує будинки.** Номери, під'їзди з квартирами, магазини, аптеки й світлофори. Вісім кольорових стилів карти, будинки можна зробити об'ємними. Торкніться будинку: адреса, графік світла на сьогодні й завтра, під'їзди, код.
- **Знаходить під'їзд за квартирою.** За даними OpenStreetMap, а де їх немає, рахує за формою будинку й пише «≈». Кожна доставка уточнює базу, а «Обійти під'їзди» закриває будинок за хвилину. Під'їзд, шлагбаум або доріжку, яких бракує, можна додати на карті.
- **Додає адреси як зручно.** Пошук, список із чату, знімок екрана із замовленням, голос або «Поділитися». Під'їзд, поверх, квартиру, код, телефон, суму й «до 14:30» Поріг знаходить у тексті сам.
- **Складає порядок з розумом.** Враховує вулиці, час «привезти до», термінові замовлення, звідки забрати й години без світла.
- **Веде голосом і у фоні.** Велосипедом, пішки або авто. Наступний поворот видно у сповіщенні, поки відкритий інший застосунок.
- **Не губиться без GPS.** Веде далі за маршрутом і швидкістю, місце можна вказати пальцем. У повітряну тривогу попередить і покаже укриття.
- **Допомагає біля дверей.** Код, квартира, решта, готові повідомлення клієнту, фото, «Не доставлено» з причиною.
- **Рахує зміну.** Доставки, чайові, готівка, кілометри, час та історія по днях.
- **Працює без зв'язку.** Місто зберігається на телефон цілком.

## Як влаштовано

Інтерфейс, пошук адрес, маршрути й навігація написані на JavaScript і лежать у `web/`. Android-застосунок (`android/`) показує їх і додає те, чого сторінка не вміє: навігацію у фоні, голос, віджет, фото, оновлення. Будинки й графіки беруться з відкритих даних «Коли Є». Вулиці, під'їзди й місця раз на місяць збираються з OpenStreetMap (`data/`).

Маршрут, коди, нотатки, телефони й гроші лишаються на телефоні. Спільними можуть стати лише додані під'їзди (місце, номер, квартири), шлагбауми й доріжки (`tools/base/`). Це вимикається в налаштуваннях.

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
