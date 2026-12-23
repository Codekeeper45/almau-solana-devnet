# Liquidity Vault

Хранилище ликвидности на Solana. Вкладчик вносит один токен и получает долю в позиции Raydium CLMM, которой управляет администратор. Программа на Anchor хранит токены на счетах PDA, выпускает доли и вызывает Raydium через CPI.

Групповой проект курса Solana Builders, AlmaU, 2026. Работает в Solana Devnet, токены тестовые.

- Сайт: [vault.kazus.kz](https://vault.kazus.kz)
- Программа: [`EGrtYqUVMoRxGbQj6YT5KhYNTdNQsybBjidq8zVJiahQ`](https://explorer.solana.com/address/EGrtYqUVMoRxGbQj6YT5KhYNTdNQsybBjidq8zVJiahQ?cluster=devnet)
- Состояние хранилища (VaultState): [`EkBXz7M3sWLqxFfbW5D19xe3ANU6xqijLVerPJPE4cCh`](https://explorer.solana.com/address/EkBXz7M3sWLqxFfbW5D19xe3ANU6xqijLVerPJPE4cCh?cluster=devnet)
- Пул Raydium CLMM: [`5d9XKBYg3VJkZjYsyCpWyfTht8KTipWLRhnPgDPrUMac`](https://explorer.solana.com/address/5d9XKBYg3VJkZjYsyCpWyfTht8KTipWLRhnPgDPrUMac?cluster=devnet)
- План показа: [DEMO.md](08-week11-clmm/capstone/DEMO.md)

## Какую задачу решает

Чтобы получать комиссии в пуле с концентрированной ликвидностью, нужны два токена в точной пропорции, выбранный диапазон цены и постоянный контроль. Когда цена выходит из диапазона, комиссии не начисляются.

Liquidity Vault сводит это к одному вкладу в токене A. Доли считает программа, позицией управляет администратор в пределах одного заданного пула, а все операции видны в Explorer.

## Команда

| Участник | Роль | Зона ответственности | Код для ревью |
|---|---|---|---|
| Эмир Яппаров | Тимлид, интеграция | Архитектура PDA и CPI, сборка, деплой, сайт. На Demo Day проводит живой показ | [`clmm()` в lib.rs](09-weeks12-13-vault/programs/simple_vault/src/lib.rs#L515-L556), [deploy-vault.mjs](08-week11-clmm/deploy-vault.mjs) |
| Тимур Долинин | Продукт и интерфейс | Проблема и сценарий вкладчика, подключение кошелька, проверка сети, порядок подписей | [app.jsx](08-week11-clmm/capstone/app.jsx), [vault-client.mjs](08-week11-clmm/capstone/vault-client.mjs), [polyfill.mjs](08-week11-clmm/capstone/polyfill.mjs) |
| Вячеслав Терехов | Учёт долей | `VaultState`, `UserCard`, расчёт долей в u128, вклад и вывод | [deposit и withdraw в lib.rs](09-weeks12-13-vault/programs/simple_vault/src/lib.rs#L45-L182) |
| Владислав Ровнов | Raydium CLMM | Токены A и B, пул, диапазоны, обмен, комиссии, ребалансировка | [инструкции стратегии в lib.rs](09-weeks12-13-vault/programs/simple_vault/src/lib.rs#L183-L231), [create-pool.mjs](08-week11-clmm/create-pool.mjs), [seed-liquidity.mjs](08-week11-clmm/seed-liquidity.mjs) |
| Руслан Казымов | Тестирование и безопасность | Сценарии отказа, проверка прав, ограничения и план развития | [проверки `Strategy` в lib.rs](09-weeks12-13-vault/programs/simple_vault/src/lib.rs#L480-L498), [vault.ts](09-weeks12-13-vault/tests/vault.ts), [verify.mjs](08-week11-clmm/verify.mjs), [test_live.py](08-week11-clmm/capstone/test_live.py) |
| Арсен Рамазанов | Экономика и риски | Источник дохода, комиссии пула, непостоянная потеря. На Demo Day объясняет сложность позиции и риски | Код не закреплён, материал: [Ограничения](#ограничения) |

Таблица показывает, кто за какую часть отвечает на защите и код-ревью. Репозиторий ведёт Эмир Яппаров, поэтому все коммиты сделаны с одного аккаунта.

## Как это работает

```text
mint A
  └── VaultState PDA ["vault", mint_a]            администратор, учёт токенов и долей, текущая позиция
        ├── хранилище A PDA ["vault_tokens", mint_a]
        ├── счёт B (ATA для mint B)
        ├── Share Mint PDA ["share_mint", mint_a]
        ├── UserCard PDA ["user_card", vault, user] одна на вкладчика
        └── NFT позиции Raydium (Token-2022)
```

Доли выпускаются по текущему курсу. Первый вклад принимается 1:1, деление округляет вниз.

```text
вклад:  shares = amount × total_shares / total_tokens
вывод:  tokens = shares × total_tokens / total_shares
```

| Инструкция | Подписывает | Что делает |
|---|---|---|
| `initialize_vault` | администратор | Создаёт VaultState, хранилище A и Share Mint |
| `create_user_card` | вкладчик | Создаёт карточку вкладчика |
| `deposit` | вкладчик | Принимает A и выпускает доли |
| `withdraw` | вкладчик | Сжигает доли и выдаёт A |
| `swap` | администратор | Обменивает A и B через Raydium с минимальным результатом |
| `open_position` | администратор | Открывает позицию, NFT принадлежит VaultState |
| `collect_fees` | администратор | Собирает комиссии, ликвидность не меняется |
| `remove_liquidity` | администратор | Возвращает A и B в хранилище |
| `close_position` | администратор | Закрывает позицию |

Вклад и вывод закрыты, пока открыта позиция или на счёте B есть остаток.

## Проверка в Devnet

Полный цикл через интерфейс, 22 декабря 2026:

| Шаг | Инструкция | Токен A в хранилище | Транзакция |
|---|---|---|---|
| Вклад 1 A | `deposit` | 77,35 → 78,35 | [5Rey7u…](https://explorer.solana.com/tx/5Rey7umFgty95yVLaLrgz4u4HJqgNfPr2XLtWeqDwSpRFYT7FqCzNFUXaHnYx1aGpNZUY9MLUhxL3k4a1ZV1NQcL?cluster=devnet) |
| Обмен 5 A на B | `swap` | 78,35 → 73,35 | [gBWJkQ…](https://explorer.solana.com/tx/gBWJkQhAESXU4gMMRiAXewQet8yuR1NngMKkP6WFARH9KdzFb7Tbqjb7m3WW5kgQrhgX3CGBaBa6nGJojnaW6PS?cluster=devnet) |
| Открытие позиции | `open_position` | 73,35 → 71,88 | [W1BD8H…](https://explorer.solana.com/tx/W1BD8HAEGKM2wDnwya1X89tJWTzDEaynqquGzwVGLuyo2S8KWZqB1zxeScZA9rrMEAkCfZ66MveBm5GuEgE4Gqf?cluster=devnet) |
| Сбор комиссий | `collect_fees` | 71,88 | [5qhgfr…](https://explorer.solana.com/tx/5qhgfrbyeErn782VkUBJYWErNnVSbmSMUdweiQ2rkQyeb2TBUkxqWnZx298N2MNPY9bzkbj18JWArZBtywsycatR?cluster=devnet) |
| Закрытие позиции | `remove_liquidity`, `close_position` | 71,88 → 73,35 | [H6Mov1…](https://explorer.solana.com/tx/H6Mov1ptrUeQiEQLkwPheY8B99crR7FxcfATyyXzaMUr6udjvfJDSnj2FXS8DqFQc1HQNfBQvSWopLWmVv7cQfz?cluster=devnet) |
| Обмен B на A | `swap` | 73,35 → 78,32 | [62jRyj…](https://explorer.solana.com/tx/62jRyjZYttijT4CnACDzz436sT88NSxQ8TvuBpbca2P5vwzzxMm8izC4a5zJAbmSEEAsmidEZ8is7bo8YWzyG1u9?cluster=devnet) |
| Вывод 0,5 доли | `withdraw` | 78,32 → 77,82 | [3H4soA…](https://explorer.solana.com/tx/3H4soAkQCCkCDxJwKPauXWYncG66DZjCBheTU1Az1dRbneha22t3b35896vfFqxi13KPmDGkT8MFy4oGjaneid9M?cluster=devnet) |

В этом прогоне комиссий не было, потому что в пуле никто не менял токены. В предыдущей проверке после трёх обменов хранилище [собрало](https://explorer.solana.com/tx/3GzSHd1pJq3Nj5jeUNSH6FarxJLuc8aYv9vmxELbyKBb8BbjcDYYWrQds3s6oiRLbzs8vKw7vji1SDDFHLwQ1VrC?cluster=devnet) 0,000907 A и 0,000259 B.

Отказы тоже проверены: [завышенный минимум](https://explorer.solana.com/tx/3qTuiHcrUk2HUnKpSd6JKpTHQNms4bLz7dbVzuMbY2oEDFVJCmEhgbTKr4hhmX4vqQUGcTWWqoSJ2KEMFQPnvLHd?cluster=devnet) отклоняет Raydium, [обмен без прав администратора](https://explorer.solana.com/tx/W82bbmx7vG6ubKCNuvj8P2PDpepwG1az8RaxoSaYN5sDo584icbUUWmFTQAQRmk6QDFaW4Q7XWEriwNoWM4di8Q?cluster=devnet) отклоняет программа. Подробности в [отчёте недель 12–13](09-weeks12-13-vault/README.md).

## Запуск

Интерфейс. Нужны Node.js, Python 3 и Phantom или Solflare в режиме Devnet:

```sh
cd 08-week11-clmm
npm ci
npm run build:capstone
python3 -m http.server 18843 --bind 127.0.0.1 --directory capstone
```

Откройте `http://localhost:18843/`. Для операций нужны тестовые SOL и токен A. Панель стратегии видна только администратору.

Проверки без кошелька, из той же папки:

```sh
npm test          # клиент принимает Devnet и отклоняет Mainnet
npm run verify    # сверяет пул, токены и комиссию с данными сети
```

Сборка программы, из папки `09-weeks12-13-vault`:

```sh
cargo build --locked --target sbpf-solana-solana --release
```

В `tests/vault.ts` лежат 12 сценариев вклада и вывода для Anchor. Они отправляют транзакции в Devnet, поэтому нужен кошелёк с тестовыми SOL. Приватные ключи в репозиторий не добавляются.

## Ограничения

- Стратегией и обновлением программы управляет один ключ. До реальных средств нужны мультиподпись, задержка обновлений и аудит.
- При открытой позиции вывести токены нельзя. Нужны частичное закрытие и аварийный выход.
- Допуск 1% при обмене рассчитывает клиент, программа проверяет только `min_out > 0`. Нужна проверка цены по оракулу.
- Ребалансировку администратор выполняет вручную.
- Около 0,03 SOL залога от закрытых позиций остаётся на VaultState, инструкции возврата нет.

Доход не гарантирован: при сильном движении цены непостоянная потеря может превысить комиссии.

## Структура репозитория

| Папка | Содержание |
|---|---|
| [09-weeks12-13-vault](09-weeks12-13-vault) | Итоговая программа `simple_vault` и тесты |
| [08-week11-clmm](08-week11-clmm) | Токены, пул Raydium, сценарии Devnet, данные прогонов в `evidence` |
| [08-week11-clmm/capstone](08-week11-clmm/capstone) | Веб-интерфейс |
| [07-week10-withdraw](07-week10-withdraw) | Неделя 10: вывод токенов |
| [06-week7-metadata](06-week7-metadata) | Неделя 7: метаданные токена |
| [05-week9-deposits](05-week9-deposits) | Неделя 9: вклады и доли |
| [04-week8-official](04-week8-official) | Неделя 8: каркас хранилища |
| [03-liquidity-vault](03-liquidity-vault) | Первый вариант каркаса |
| [02-token-practice](02-token-practice) | Практика с SPL-токенами |
| [01-weeks-1-6](01-weeks-1-6) | Задания недель 1–6 |

Папки 01–07 содержат учебные работы Эмира Яппарова по неделям курса.

Стек: Rust, Anchor 0.31.1, Raydium SDK v2, web3.js, React 19, Astryx.
