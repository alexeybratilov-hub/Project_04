# Сторонние компоненты и лицензии

Проект использует следующие библиотеки и ресурсы. Все они распространяются по лицензиям, совместимым с приватным использованием; при публикации сборки сохраняйте тексты лицензий.

## Runtime-зависимости

| Компонент | Лицензия | Использование |
|---|---|---|
| React, React DOM | MIT | UI |
| lucide-react | ISC | иконки |
| docx | MIT | генерация Word-документов |
| jspdf | MIT | генерация PDF |
| fflate | MIT | разбор/сборка OOXML (`.docx`-шаблоны, `.xlsx`/`.xlsm` и ZIP-пакеты) |
| html2canvas, dompurify | MIT / Apache-2.0 | транзитивные зависимости jsPDF |

## Шрифты

| Шрифт | Лицензия | Примечание |
|---|---|---|
| Manrope | SIL Open Font License 1.1 | интерфейс (`@fontsource-variable/manrope`) |
| JetBrains Mono | SIL Open Font License 1.1 | моноширинный, числа (`@fontsource-variable/jetbrains-mono`) |
| DejaVu Sans (Regular, Bold) | Bitstream Vera Fonts License / Public Domain-совместимая | встроен base64 в `src/data/cyrillicFont.ts` для кириллицы в PDF |

Текст лицензии Bitstream Vera:

```
Copyright (c) 2003 by Bitstream, Inc. All Rights Reserved.
Bitstream Vera is a trademark of Bitstream, Inc.

Permission is hereby granted, free of charge, to any person obtaining a copy
of the fonts accompanying this license ("Fonts") and associated documentation
files (the "Font Software"), to reproduce and distribute the Font Software,
including without limitation the rights to use, copy, merge, publish,
distribute, and/or sell copies of the Font Software, and to permit persons to
whom the Font Software is furnished to do so, subject to the following
conditions:

The above copyright and trademark notices and this permission notice shall be
included in all copies of one or more of the Font Software typefaces.

The Font Software may be modified, altered, or added to, and in particular the
designs of glyphs or characters in the Fonts may be modified and additional
glyphs or characters may be added to the Fonts, only if the fonts are renamed
to names not containing either the words "Bitstream" or the word "Vera".

This License becomes null and void to the extent applicable to Fonts or Font
Software that has been modified and is distributed under the "Bitstream Vera"
names.
```

## Разработка

| Компонент | Лицензия |
|---|---|
| TypeScript, Vite, Vitest | MIT |
| Tailwind CSS | MIT |
| vite-plugin-pwa, Workbox | MIT |

## Нативная Rust-версия (`rust/`)

| Крейт | Лицензия | Использование |
|---|---|---|
| eframe / egui (0.31) | MIT OR Apache-2.0 | нативный GUI (окно, виджеты, glow) |
| serde, serde_json | MIT OR Apache-2.0 | сериализация JSON и структур |
| chrono | MIT OR Apache-2.0 | даты и время |
| uuid | MIT OR Apache-2.0 | генерация идентификаторов |
| rfd | MIT | системные диалоги выбора файлов |
| zip (2.6.1) | MIT | упаковка DOCX (OOXML) |
| quick-xml | MIT | зарезервирован для разбора OOXML |
| calamine (0.30) | MIT | чтение XLSX при импорте |
| rust_xlsxwriter | MIT OR Apache-2.0 | запись XLSX при экспорте |
| printpdf | MIT | генерация PDF |
| anyhow | MIT OR Apache-2.0 | обработка ошибок |
| open | MIT | открытие папки данных в проводнике |

Точные версии и транзитивные зависимости — в `rust/Cargo.lock`. Тексты лицензий крейтов доступны в их репозиториях и в каталоге исходников, загруженном Cargo.

### Дополнение v2.1.0 (`rust/`)

| Крейт | Лицензия | Использование |
|---|---|---|
| regex | MIT OR Apache-2.0 | поиск тегов и разбор XML/текста |
| encoding_rs | (Apache-2.0 OR MIT) AND BSD-3-Clause | декодирование Windows-1251 при импорте CSV |
| ureq (json, tls) | MIT OR Apache-2.0 | HTTP-клиент LLM-студии |
| rustls / rustls-pki-types / rustls-webpki | Apache-2.0 OR ISC OR MIT / MIT OR Apache-2.0 / ISC | TLS для HTTPS-провайдеров LLM (транзитивно через ureq) |
| ring | Apache-2.0 AND ISC | криптография TLS (транзитивно) |
| webpki-roots | CDLA-Permissive-2.0 | корневые сертификаты TLS (транзитивно) |
| flate2, miniz_oxide | MIT OR Apache-2.0 / MIT OR Zlib OR Apache-2.0 | сжатие (транзитивно) |
| idna, url, percent-encoding | MIT OR Apache-2.0 | разбор URL (транзитивно) |

Шрифт DejaVu Sans Regular (`rust/assets/DejaVuSans.ttf`) — тот же, что уже используется веб-версией (Bitstream Vera Fonts License + Public Domain, см. выше). Точный набор версий и транзитивных крейтов — `rust/Cargo.lock`.


### Дополнение v2.2.0 (`rust/`)

Новые внешние библиотеки не добавлялись: задействована feature `dates` уже подключённого `calamine` (использует уже имеющийся `chrono`) и стандартные средства Rust. Встроенные обезличенные DOCX-бланки (`rust/assets/templates/`) — формы документов заказчика с заменой персональных данных и реквизитов на теги; они не являются сторонними библиотеками и распространяются в составе проекта. Сторонние шрифты и текст лицензий не изменялись.
