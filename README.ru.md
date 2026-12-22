<!-- header:start -->
<p align="center"><img src=".github/assets/banner-ru.png" alt="Поріг: Маршрут курьера до самой двери, с кодом домофона" width="100%"></p>

<p align="center">
<a href="https://github.com/vkardin/porih/releases/latest"><img src="https://raw.githubusercontent.com/vkardin/vkardin/main/assets/readme/button-porih-download-ru.svg" height="46" alt="Скачать"></a>
<a href="https://vkardin.github.io/porih/ru/"><img src="https://raw.githubusercontent.com/vkardin/vkardin/main/assets/readme/button-porih-site-ru.svg" height="46" alt="Сайт"></a>
</p>

<p align="center">Android 8 и новее · бесплатно · MIT<br>
<a href="README.md">English</a> · <b>Русский</b> · <a href="README.uk.md">Українська</a></p>
<!-- header:end -->

**Поріг** (по-украински «порог») ведёт курьера от списка адресов до самой двери: дома с номерами и подъездами на карте, порядок объезда, навигация голосом и код домофона крупными цифрами, когда вы уже у подъезда.

Поріг знает графики отключений света из [«Коли Є»](https://github.com/vkardin/koly): каждый дом на карте окрашен по свету, а у каждого адреса видно, будет ли там свет, когда вы приедете.

## Скачать

[Последний релиз](https://github.com/vkardin/porih/releases/latest): файл `porih-….apk`, Android 8 и новее. Android может предупредить о приложении не из магазина, разрешите установку. Дальше приложение обновляется само, пока закрыто. Проверить обновление вручную можно в настройках.

## Что умеет

- **Показывает дома.** Номера, подъезды с квартирами, магазины, аптеки и светофоры. Восемь цветовых стилей карты, дома можно сделать объёмными. Нажмите на дом: адрес, график света на сегодня и завтра, подъезды, код.
- **Находит подъезд по квартире.** По данным OpenStreetMap, а где их нет, считает по форме дома и пишет «≈». Каждая доставка уточняет базу, а «Обойти подъезды» закрывает дом за минуту. Недостающий подъезд, шлагбаум или дорожку можно добавить на карте.
- **Добавляет адреса как удобно.** Поиск, список из чата, скриншот заказа, голос или «Поделиться». Подъезд, этаж, квартиру, код, телефон, сумму и «до 14:30» Поріг находит в тексте сам.
- **Строит порядок с умом.** Учитывает улицы, время «привезти до», срочные заказы, откуда забрать и часы без света.
- **Ведёт голосом и в фоне.** На велосипеде, пешком или на машине. Следующий поворот виден в уведомлении, пока открыто другое приложение.
- **Не теряется без GPS.** Ведёт дальше по маршруту и скорости, место можно указать пальцем. В воздушную тревогу предупредит и покажет укрытия.
- **Помогает у двери.** Код, квартира, сдача, готовые сообщения клиенту, фото, «Не доставлено» с причиной.
- **Считает смену.** Доставки, чаевые, наличные, километры, время и история по дням.
- **Работает без связи.** Город сохраняется на телефон целиком.

## Как это работает

Интерфейс, поиск адресов, маршруты и навигация написаны на JavaScript и лежат в `web/`. Приложение для Android (`android/`) показывает их и добавляет то, чего страница не умеет: навигацию в фоне, голос, виджет, фото, обновления. Дома и графики берутся из открытых данных «Коли Є». Улицы, подъезды и места раз в месяц собираются из OpenStreetMap (`data/`).

Маршрут, коды, заметки, телефоны и деньги остаются на телефоне. Общими могут стать только добавленные подъезды (место, номер, квартиры), шлагбаумы и дорожки (`tools/base/`). Это выключается в настройках.

```
npm test                          # проверки ядра
cd android && ./gradlew assembleDebug
```

## Обратная связь и поддержка

- Ошибки и идеи: [GitHub Issues](https://github.com/vkardin/porih/issues)
- Программа бесплатная. Если она вам помогает, её можно поддержать на [Ko-fi](https://ko-fi.com/vkardin) или [Donatello](https://donatello.to/vkardin). Звезда здесь тоже помогает.

## Лицензия

[MIT](LICENSE) © vkardin

<!-- project-family:start -->
## Другие программы

<p><a href="https://vkardin.github.io/video-glow/ru/"><img align="top" width="33.33%" src="https://raw.githubusercontent.com/vkardin/vkardin/main/assets/readme/tile-video-glow-ru.svg" alt="Video Glow: Мягкий свет вокруг видео в цвет кадра"></a><a href="https://vkardin.github.io/leveler/ru/"><img align="top" width="33.33%" src="https://raw.githubusercontent.com/vkardin/vkardin/main/assets/readme/tile-leveler-ru.svg" alt="Leveler: Диалоги слышно, взрывы не оглушают"></a><a href="https://vkardin.github.io/snapt/ru/"><img align="top" width="33.33%" src="https://raw.githubusercontent.com/vkardin/vkardin/main/assets/readme/tile-snapt-ru.svg" alt="Snapt: Скриншот одной клавишей, стрелки сразу поверх"></a><a href="https://vkardin.github.io/video-drift/ru/"><img align="top" width="33.33%" src="https://raw.githubusercontent.com/vkardin/vkardin/main/assets/readme/tile-video-drift-ru.svg" alt="Video Drift: Видео в окошке поверх всего остального"></a><a href="https://vkardin.github.io/koly/ru/"><img align="top" width="33.33%" src="https://raw.githubusercontent.com/vkardin/vkardin/main/assets/readme/tile-koly-ru.svg" alt="Коли Є: Когда выключат и когда включат свет"></a><a href="https://vkardin.github.io/blackoutmode/ru/"><img align="top" width="33.33%" src="https://raw.githubusercontent.com/vkardin/vkardin/main/assets/readme/tile-blackoutmode-ru.svg" alt="BlackoutMode: Ноутбук доживает до конца отключения"></a><a href="https://vkardin.github.io/tukk/ru/"><img align="top" width="33.33%" src="https://raw.githubusercontent.com/vkardin/vkardin/main/assets/readme/tile-tukk-ru.svg" alt="Tukk: Встряхнул телефон, загорелся фонарик"></a><a href="https://vkardin.github.io/klokko/ru/"><img align="top" width="33.33%" src="https://raw.githubusercontent.com/vkardin/vkardin/main/assets/readme/tile-klokko-ru.svg" alt="Klokko: Спокойные часы, пока телефон заряжается"></a><a href="https://vkardin.github.io/uni-homebot/ru/"><img align="top" width="33.33%" src="https://raw.githubusercontent.com/vkardin/vkardin/main/assets/readme/tile-uni-homebot-ru.svg" alt="UNI: Домашний сервер отвечает в Telegram"></a></p>

<p align="center"><a href="https://vkardin.github.io/ru/">Все программы</a> · <a href="https://github.com/vkardin">github.com/vkardin</a></p>
<!-- project-family:end -->
