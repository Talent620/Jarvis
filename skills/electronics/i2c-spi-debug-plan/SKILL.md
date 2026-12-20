# Diagnostyka magistral I2C i SPI (oscyloskop / logika)

> Kategoria: `electronics` | ID: `electronics/i2c-spi-debug-plan` | Standard: **JARVIS 7.0 Expert Skill**

## Cel operacyjny
Systematycznie namierzyć problem braku komunikacji między mikrokontrolerem (ESP32/Arduino) a czujnikiem lub wyświetlaczem.

## Procedura krok po kroku
1. Zmierz napięcie zasilania (`3.3 V` vs `5 V`) i ciągłość wspólnej masy `GND` — upewnij się, że nie mieszasz poziomów logicznych bez konwertera.
2. Dla I2C sprawdź rezystory podciągające `pull-up` na SDA i SCL (`2.2–4.7 kΩ` dla `3.3 V`) oraz uruchom skan adresów (`0x03–0x77`).
3. Dla SPI zweryfikuj zamianę `MOSI/MISO`, stan linii `CS` (aktywny niski) oraz zgodność trybu zegara `CPOL/CPHA` (najczęściej Mode 0).
4. Obniż częstotliwość zegara na czas diagnostyki (`I2C 100 kHz`, `SPI 1 MHz`) i wyklucz za długie przewody stykowe (`> 15 cm`).
5. Na analizatorze logicznym sprawdź obecność bitu `ACK` po adresie I2C lub odpowiedź rejestru `WHO_AM_I` po SPI.

## Kluczowe wzory i parametry graniczne
Minimalna rezystancja pull-up I2C: `R_min = (Vdd - 0.4 V) / 3 mA`; maksymalna: ograniczona pojemnością magistrali `Cb` (`t_r = 0.8473 * R * Cb`).

## Komendy / narzędzia
Linux/RPi I2C scan: `i2cdetect -y 1` (gdy sprzęt udostępnia magistralę).

## Bezpieczeństwo i RiskGuard
Pracuj wyłącznie na bezpiecznych napięciach niskich (3.3–24 V DC); nigdy nie podpinaj analizatora logicznego do obwodów 230 V AC.

## Kryteria odbioru (Definition of Done)
- Potwierdzony adres/ACK urządzenia lub dokładna lokalizacja usterki (zasilanie, pull-up, adres, tryb SPI).
