<p align="center">
  <img src="deploy/docs/screens/mist.svg" width="100%" alt="Mist — PXE, unicast i multicast">
</p>

<h1 align="center">Obrazy dysków w szkolnej pracowni</h1>

<p align="center">
  Przygotuj jeden komputer i zapisz jego obraz. Przywróć pojedyncze stanowisko z menu PXE<br>
  lub wyślij obraz na wszystkie komputery w sali z poziomu przeglądarki.
</p>

<p align="center">
  <a href="README.md"><strong>English</strong></a> &nbsp; · &nbsp;
  <a href="#instalacja">Instalacja</a> &nbsp; · &nbsp;
  <a href="deploy/docs/operations-pl.md">Poradnik administratora</a> &nbsp; · &nbsp;
  <a href="https://github.com/nekusek/mist-project/releases/tag/lab-a4936e4">Wydanie testowe</a>
</p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="deploy/docs/screens/overview-pl-dark.png">
  <img src="deploy/docs/screens/overview-pl-light.png" width="100%" alt="Panel Mist pokazuje wdrożenie multicast na dwóch komputerach, przywracanie jednego stanowiska i wolne miejsce na obrazy">
</picture>

<p align="center"><sub>Dane przykładowe · Panel po polsku i angielsku · <a href="deploy/docs/screens/overview-pl-light.png">Motyw jasny</a> / <a href="deploy/docs/screens/overview-pl-dark.png">Motyw ciemny</a></sub></p>

## Od jednego stanowiska do całej pracowni

| Co chcesz zrobić? | Jak to zrobić w Mist? |
| --- | --- |
| Zapisać gotową konfigurację | Zarejestruj komputer wzorcowy, przypisz mu obraz i wybierz **Przechwyć obraz**. Mist kompresuje dane za pomocą Zstandard i sprawdza sumę SHA-256. |
| Przywrócić jeden komputer | W menu PXE wybierz **Deploy image** lub zleć zadanie w zakładce **Komputery**. Możesz odtworzyć cały dysk albo pojedynczą partycję o zgodnym układzie. |
| Przywracać stanowiska w miarę ich uruchamiania | Wybierz grupę i kliknij **Wdróż na grupie**. Każdy komputer pobiera obraz osobno w trybie unicast. |
| Przywrócić całą salę jednocześnie | Wybierz **Multicast**. Mist czeka na gotowość odbiorców, a następnie wysyła każdą partycję jednym wspólnym strumieniem przez udpcast. |
| Dodać miejsce na obrazy | Zamontuj dysk na serwerze i wskaż pusty katalog w **Obrazy dysków → Dodaj magazyn**. Istniejące obrazy pozostaną na swoim miejscu. |

<details>
<summary><strong>Zobacz menu PXE i sposób przywracania obrazu przy stanowisku</strong></summary>

<p align="center"><img src="deploy/docs/screens/pxe-menu.png" width="560" alt="Menu UEFI Mist z opcjami Windows, Ubuntu, przywracania obrazu i rejestracji"></p>

Na zarejestrowanym komputerze wybierz **Deploy image**, wpisz osobne hasło PXE i naciśnij <kbd>Ctrl</kbd> + <kbd>X</kbd>. Wybierz obraz i sprawdź cel przed zatwierdzeniem. **Przywrócenie nadpisuje wybrany dysk lub partycję.** Zadania zatwierdzone w panelu mogą wykonać się bez obecności administratora.

</details>

## Instalacja

> [!WARNING]
> To wydanie testowe. Zacznij w wydzielonym VLAN-ie na zapasowym komputerze. Zachowaj osobne kopie danych. Domyślnie ruch HTTP i transmisja multicast są nieszyfrowane.

Przygotuj czysty serwer **Debian 13 amd64** z systemd, stałym adresem IPv4, Gitem i dostępem do internetu. Instalator pobierze [gotowy serwer, panel i klienta PXE](https://github.com/nekusek/mist-project/releases/tag/lab-a4936e4) i sprawdzi sumy SHA-256.

```bash
git clone --branch main https://github.com/nekusek/mist-project.git
cd mist-project
sudo bash install.sh
```

Jeśli chcesz najpierw przejrzeć ustawienia bez wprowadzania zmian, przed instalacją uruchom `bash install.sh --plan`.

1. **Sieć** — Wybierz język i potwierdź adres serwera. Jeśli OPNsense przydziela adresy i podaje opcje PXE, wybierz `external`. Jeśli Mist ma podawać tylko opcje PXE, wybierz `proxy`. Tryb `dhcp` uruchamiaj wyłącznie w wydzielonej sieci bez innego serwera DHCP.
2. **Pierwsze logowanie** — Zapisz jednorazowy kod z terminala. Otwórz adres panelu, zaloguj się danymi `mist` / `password`, podaj kod i ustaw nowe hasło.
3. **Pierwszy rozruch** — Wybierz **Konfiguracja Mist → Menu PXE** i ustaw osobne hasło dla obsługi pracowni. W wydaniu `lab-a4936e4` otwórz **Menu PXE** bezpośrednio. Uruchom komputer wzorcowy z sieci i zarejestruj go. Przy zewnętrznym DHCP ustaw `next-server` na adres Mist. Dla UEFI x64 wybierz plik `snponly.efi`, a dla starszego BIOS-u `undionly.kpxe`.

**Masz już Mist?** [Sprawdź obsługiwane wersje i sposób aktualizacji](deploy/docs/operations-pl.md#aktualizacja-mist-i-klienta-pxe).

## Zgodność i dokumentacja

Serwer napisany w Go zawiera panel w React i korzysta z bazy SQLite. Klient x86-64 uruchamia Linuksa 6.12 LTS przez iPXE. Tryb automatyczny wymaga jednego zapisywalnego dysku stałego. Serwer umożliwia [osobny wybór źródła i celu](deploy/docs/operations-pl.md#wybór-dysków) dla każdego komputera. Jedno zadanie obejmuje jeden dysk lub partycję. Mist nie zmniejsza partycji.

W QEMU sprawdzono przywracanie partycji ext4 oraz multicast z dwoma odbiorcami. Przed wdrożeniem na całą salę przetestuj własny sprzęt, obrazy i konfigurację przełącznika.

- [Instalacja, aktualizacja i odzyskiwanie danych](deploy/docs/operations-pl.md)
- [Sieć PXE, multicast i diagnostyka IGMP](deploy/docs/multicast-igmp.md)
- [Wyniki testów i znane ograniczenia](deploy/docs/validation.md)
- [Kompilacja ze źródeł (po angielsku)](deploy/docs/operations-en.md#build-a-local-installation-set)

[Licencja GNU GPL v3.0](LICENSE) · [Zgłoś problem](https://github.com/nekusek/mist-project/issues)
