<!-- header:start -->
<p align="center"><img src=".github/assets/banner-ru.png" alt="Поріг: Маршрут курьера до самой двери, с кодом домофона" width="100%"></p>

<p align="center">
<a href="https://github.com/vkardin/porih/releases/latest"><img src="https://raw.githubusercontent.com/vkardin/vkardin/main/assets/readme/button-porih-download-ru.svg" height="46" alt="Скачать"></a>
<a href="https://vkardin.github.io/porih/ru/"><img src="https://raw.githubusercontent.com/vkardin/vkardin/main/assets/readme/button-porih-site-ru.svg" height="46" alt="Сайт"></a>
</p>

<p align="center">Android 8 и новее · бесплатно · MIT<br>
<a href="README.md">English</a> · <b>Русский</b> · <a href="README.uk.md">Українська</a></p>
<!-- header:end -->

**Поріг** (по-украински «порог») собирает маршрут курьера на одном экране: адреса на карте, кратчайший порядок объезда, навигация до двери и код домофона крупными цифрами, когда вы уже у подъезда.

Поріг знает графики отключений света из [«Коли Є»](https://github.com/vkardin/koly), поэтому у каждого адреса видно, будет ли там свет, когда вы приедете. Если не будет, вы заранее знаете, что лифт и домофон могут не работать.

## Скачать

[Последний релиз](https://github.com/vkardin/porih/releases/latest): файл `porih-….apk`, Android 8 и новее. Android может предупредить о приложении не из магазина, разрешите установку. Дальше приложение обновляется само.

## Что умеет

- **Добавляет адреса как удобно.** Поиск, вставленный список из чата или «Поделиться» из приложения доставки. Подъезд, этаж, квартиру и код Поріг находит в тексте сам.
- **Строит порядок.** Одна кнопка складывает кратчайший объезд по улицам, а порядок можно поменять вручную.
- **Ведёт до двери.** Своя навигация по улицам с подсказками поворотов, пешком, на велосипеде или на машине. Когда вы на месте, на экране код, подъезд и квартира.
- **Помнит подъезды.** Код и заметки к дому сохраняются и подставляются в следующий раз.
- **Считает время.** Когда будете на каждой точке и когда закончите, с учётом минут на передачу.
- **Работает одной рукой и без связи.** Кнопки внизу, любое действие можно отменить. Улицы, дома и графики, которые уже открывались, остаются на телефоне.

## Как это работает

Интерфейс, поиск адресов, маршруты и навигация написаны на JavaScript и лежат в `web/`. Приложение для Android (`android/`) показывает их и добавляет то, чего страница не умеет: «Поделиться», удержание экрана, вибрацию, обновления. Дома, улицы и графики берутся из открытых данных «Коли Є».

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
