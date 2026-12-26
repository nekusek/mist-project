# Instalacja, obsługa i odzyskiwanie Mist

## Pierwsze uruchomienie

Gałąź `main` zawiera kod testowy do użytku w laboratorium. Nie wystawiaj interfejsu do Internetu. Przed podłączeniem pracowni wydziel sieć zarządzania, zabezpiecz dostęp do serwera i klienta rozruchowego oraz wykonaj kopie danych testowych. Zlecone zadanie może rozpocząć zapis przy następnym rozruchu PXE, także po WoL.

### Instalacja z GitHuba

Przygotuj czysty Debian 13 amd64 z systemd, stałym adresem IPv4, Gitem i dostępem do Internetu. Kreator obsługuje też Ubuntu amd64 z systemd. Wykonaj w terminalu

```bash
git clone --branch main https://github.com/nekusek/mist-project.git
cd mist-project
sudo bash install.sh
```

**Pierwsze logowanie.** Nowa instalacja interaktywna automatycznie tworzy konto `mist` z hasłem tymczasowym `password`. Zachowaj jednorazowy kod aktywacji pokazany w terminalu. Nie trafia do dziennika instalacji. Wpisz login i hasło w panelu, podaj kod i dwukrotnie wpisz nowe hasło (8–72 bajty). Do tego czasu serwer nie wydaje sesji administratora. Po zmianie stare hasło i kod przestają działać. Przeprowadź tę operację w zaufanej sieci. Domyślne połączenie HTTP nie jest szyfrowane.

Gdy zgubisz kod, jako administrator serwera ustaw nowe, prywatne hasło w konsoli Bash. Polecenie resetuje hasło konta `mist` i unieważnia kod.

```bash
sudo -v
read -rs -p 'Nowe hasło (8–72 bajty) ' nowe; echo
printf '%s\n' "$nowe" | sudo /usr/local/bin/mist -config /etc/mist/config.json reset-password mist -
unset nowe
```

Na początku wybierz **1 Polski** albo **2 English**. Polecenie `bash install.sh --plan` pozwala przejść przez wszystkie ustawienia bez wprowadzania zmian i podawania hasła. Potrzebuje narzędzi `ip` i `ss` z pakietu iproute2. Podczas instalacji na minimalnym systemie kreator może najpierw poprosić o zgodę na doinstalowanie zależności.

Instalator wykrywa system i proponuje rodzinę pakietów. Debian, Ubuntu i ich pochodne korzystają z APT. Do wyboru są też RHEL i Fedora (DNF), Arch (pacman) i Alpine (apk). Wybór musi odpowiadać systemowi serwera.

**Sieć serwera.** Domyślnie kreator pozostawia bieżące ustawienia. Opcja 2 ustawia statyczny adres IPv4, prefiks, bramę i DNS. W OPNsense zarezerwuj adres lub wybierz go poza pulą DHCP. Zmianę wykonuj z lokalnej konsoli. Obsługiwane są proste profile ifupdown i NetworkManager z jednym IPv4 oraz przejście z DHCP na statyczny IPv4 w prostym profilu Netplan. Złożone trasy i konfiguracje wieloadresowe ustaw ręcznie przed instalacją.

Przed zmianą sprawdź podsumowanie i potwierdź operację. Instalator tworzy kopię konfiguracji w `/var/backups/mist-network.*`. Po zmianie sprawdza adres, trasę domyślną i konfigurację PXE. Sprawdź łączność i w ciągu 90 sekund zatwierdź ustawienia. W razie błędu aktywacji, odmowy lub upływu czasu instalator podejmuje próbę przywrócenia poprzedniej konfiguracji. Potwierdzone ustawienia pozostają w systemie również w przypadku późniejszego błędu instalacji.

Tryb standardowy obejmuje ustawienia sieci, katalog obrazów i DHCP. Tryb zaawansowany dodaje wybór pierwszego portu multicastu (liczba parzysta od 1024 do 65436, domyślnie 9000) oraz, tylko w trybie `--source`, liczby równoległych zadań kompilacji iPXE i jądra (1–64, domyślnie 4). Multicast korzysta ze 100 kolejnych portów UDP. Dostosuj reguły zapory do ustawionego zakresu.

Przy DHCP na OPNsense wybierz **1** (`external`), jeśli serwer DHCP przekazuje także opcje rozruchowe. W trybie **2** (`proxy`) Mist odpowiada na żądania PXE, a istniejący serwer nadal przydziela adresy. Tryb **3** (`dhcp`) wymaga odizolowanego VLAN-u bez innego serwera DHCP, wpisania słowa `DHCP` i podania puli. Bramę w tej samej podsieci i serwer DNS można pominąć. Ich adresy nie mogą należeć do puli.

Instalator pobierze [gotowy pakiet amd64 lab-a4936e4](https://github.com/nekusek/mist-project/releases/tag/lab-a4936e4) (około 39 MiB), sprawdzi sumę SHA256 z repozytorium i zweryfikuje pliki. Serwer, panel oraz klient PXE są gotowe do instalacji bez Dockera, Go i Node.js. Do samodzielnej kompilacji całego projektu służy `sudo bash install.sh --source`. Ten tryb wymaga kilku GB wolnego miejsca i w razie potrzeby instaluje Dockera, który może zmienić reguły zapory.

Wybory pozostają w historii terminala. Użyj `sudo env NO_COLOR=1 MIST_PROGRESS=plain bash install.sh`, aby wyłączyć kolory i animację. Pełny przebieg znajdziesz w `/var/log/mist-install.*`. Ponowne uruchomienie instalatora zachowuje istniejące konta i konfigurację.

W trybie bezobsługowym użyj zmiennych opisanych niżej z `sudo env … bash install.sh` bez `MIST_ASSET_DIR`. Możesz dodatkowo ustawić `MIST_LANG=pl`, `MIST_PROFILE=2`, `MIST_JOBS=4`, `MIST_MCAST_BASE_PORT=9000`. Tryb własnego DHCP wymaga `MIST_CONFIRM_DHCP=DHCP`, `MIST_DHCP_START` i `MIST_DHCP_END`. Opcjonalne adresy to `MIST_DHCP_GATEWAY` i `MIST_DHCP_DNS`.

W trybie bezobsługowym podaj prywatne hasło przez `MIST_ADMIN_PASSWORD_FILE`. Dla statycznego adresu ustaw `MIST_ADDRESS_MODE=static`, `MIST_SERVER_IP`, `MIST_SERVER_PREFIX`, `MIST_SERVER_GATEWAY`, `MIST_SERVER_DNS` i potwierdź pełnym adresem, np. `MIST_CONFIRM_NETWORK=192.0.2.23/24`. Ten tryb nie czeka na potwierdzenie w terminalu.

### Instalacja z gotowego pakietu

Na czystej maszynie pobierz archiwum `mist-lab-a4936e4-amd64.tar.gz` z wydania testowego. Sprawdź jego sumę, rozpakuj je i uruchom dołączony instalator. Archiwum zawiera serwer i pliki PXE. Instalacja zależności systemowych nadal może wymagać dostępu do repozytoriów dystrybucji.

```sh
echo '4e25ec6f6f04f172c8e2a212b398a7ff96da33f35e0911f48f387e6b40f55ae2  mist-lab-a4936e4-amd64.tar.gz' | sha256sum -c - &&
tar -xzf mist-lab-a4936e4-amd64.tar.gz &&
cd mist-lab &&
sudo bash install.sh
```

1. Wskaż interfejs PXE i interfejs multicastu. Zachowaj dotychczasowe IPv4 lub skonfiguruj adres statyczny. Ustaw port 80 lub inny wolny port. Nie używaj adresu przydzielanego losowo przez DHCP.
2. Wybierz dedykowany katalog obrazów, np. `/images`. Domyślnie jest to `/var/lib/mist/images`. Katalog TFTP nowej instalacji to `/var/lib/mist/tftp`. Trzymaj prywatne pliki, bazę i obrazy poza TFTP.
3. Dla szkolnego DHCP wybierz `external`. Zapoznaj się z [konfiguracją sieci](multicast-igmp.md). DHCP na Mist wymaga osobnego potwierdzenia, puli i odizolowanego segmentu.
4. Ustaw unikatowe hasło administratora o długości 8–72 bajtów zgodnie z komunikatami użytej wersji. Zabezpiecz `/etc/mist/config.json` oraz kopie zapasowe. Użytkownik z dostępem do kluczy może podszyć się pod klienta.
5. Sprawdź adres z końcowego raportu, `/api/v1/health` i `/api/v1/auth/me` oraz stan usług. W drugim żądaniu `setup_required` powinno mieć wartość `false`. Jeżeli po migracji aplikacja prosi o pierwsze konto, zatrzymaj usługę i sprawdź `db_path` przed utworzeniem użytkownika.

```sh
sudo systemctl status mist mist-pxe
sudo journalctl -u mist -u mist-pxe -n 100
sudo ss -luntp
sudo jq -r '.public_url' /etc/mist/config.json
```

Instalator zapisuje log `/var/log/mist-install.*`. Po wykryciu konfiguracji kończy pracę bez zmiany użytkowników. Przy przerwanej instalacji sprawdź pliki i dziennik przed wznowieniem. Tryb `--check` wykrywa system, architekturę, init i dostępne adresy. Nie instaluje pakietów. Przy uruchomieniu z potoku tylko pytania korzystają z `/dev/tty`. Jeśli serwer nie ma terminala, podaj plik z jedną linią hasła, dostępny tylko dla roota. Przykład wymaga podstawienia nazwy własnego interfejsu i przygotowania prywatnego pliku poza repozytorium.

```sh
sudo env MIST_ASSET_DIR="$PWD" MIST_NONINTERACTIVE=1 \
  MIST_ADMIN_PASSWORD_FILE=/run/mist-admin-password \
  MIST_PXE_IFACE=ens18 MIST_MCAST_IFACE=ens18 MIST_PXE_MODE=external \
  MIST_HTTP_PORT=80 MIST_IMAGES_DIR=/images sh scripts/install.sh
```

Skrypt obsługuje gałęzie pakietowe Debian/Ubuntu, Alpine, Arch i rodziny RHEL/Fedora. Dostępność programu `udp-sender` zależy od repozytoriów dystrybucji. W razie braku zainstaluj sprawdzone udpcast z zaufanego repozytorium. Pakiet lokalny zawiera klienta udp-receiver, a serwer korzysta z narzędzia systemowego. Dla OpenRC użyj `rc-service mist status` oraz `rc-service mist-pxe status`. Nie wyłączaj SELinux. Sprawdź odmowy AVC i kontekst TFTP poleceniami `ausearch -m AVC -ts recent`, `ls -Zd` i `matchpathcon`. Nadaj lokalne reguły dotyczące tylko wybranych ścieżek i portów zgodnie z polityką szkoły. Instalator nie zmienia ACL sieci ani reguł firewalla.

## Aktualizacja Mist i klienta PXE

Obsługiwane są niezmienione instalacje `lab-719f270`, `lab-a5dcb3b`, `lab-disks`, `lab-6bd66fd`, `lab-9cd2b17`, `lab-042682e`, `lab-30eb5e7` i `lab-f6b1a61`.

Aktualizator `--update` pobiera wydanie `lab-a4936e4`. Zachowuje konta, adres IP, tryb DHCP i obrazy. Dla lokalnych kompilacji oznaczonych `main-…` potrzebna jest osobna migracja. Wstrzymaj harmonogramy, poczekaj na zakończenie zadań i sesji multicast. Nie uruchamiaj klientów przez PXE w trakcie aktualizacji. W katalogu repozytorium na serwerze Debian amd64 z systemd wykonaj

```bash
git pull --ff-only origin main
sudo bash install.sh --update
```

Skrypt sprawdza poprzednie pliki i kolejkę. Po potwierdzeniu tworzy w `/var/backups/mist-*` kopię bazy, konfiguracji i trzech wymienianych plików. Sprawdza kopię bazy i podmienia serwer, plik rozruchowy BIOS oraz initramfs. Przy nieudanym starcie próbuje przywrócić poprzednie pliki i uruchomić usługę. Obrazy pozostają na miejscu. Własne kompilacje i zmodyfikowane pliki wymagają osobnej migracji.

Odśwież panel przez Ctrl+F5. Otwórz **Konfiguracja Mist → Menu PXE** (w wydaniu `lab-a4936e4` bezpośrednio **Menu PXE**), zaznacz **Pokaż „Deploy image”**, wprowadź **Hasło PXE** i kliknij **Zapisz menu PXE**. Wybierz 10–72 znaki dostępne na klawiaturze USA, bez spacji. Jeśli nadal używasz starego PIN-u, zmień go na osobne hasło. Aktualizacja zachowuje dotychczasowe hasło. Przekaż osobne hasło wyłącznie upoważnionym pracownikom. Bez hasła ręczne wdrożenia są zablokowane.

Na włączonym w ewidencji, zarejestrowanym komputerze wybierz **Deploy image**, wpisz hasło i zatwierdź przez Ctrl+X. Wybierz dostępny, przechwycony obraz i potwierdź nadpisanie dysku lub partycji. Po sprawdzeniu hasła serwer udziela jednorazowej zgody na 90 sekund dla danego komputera, adresu IP i operacji. Hasło jest też wymagane do ręcznego przechwytywania obrazu i dołączania do multicastu. Obraz przypisujesz w panelu. Rejestracja PXE nie udostępnia listy obrazów.

**Bezpieczeństwo sieci.** Zadania zlecone przez administratora lub harmonogram nadal wykonują się automatycznie. Domyślne połączenie HTTP nie szyfruje hasła. DHCP i TFTP nie potwierdzają tożsamości serwera. Odizoluj ruch PXE od sieci uczniowskiej i ogranicz dostęp do panelu. Nie używaj hasła z panelu ani domeny. Blokada w menu Mist nie chroni przed startem z innych nośników ani podszywaniem się pod komputer w niezaufanej sieci.

Panel obsługuje jedną pracownię na serwer. Stare harmonogramy zachowują przypisania do sal. Nowy harmonogram dla wszystkich włączonych hostów obejmie także komputery dodane przed jego wykonaniem.

### Ekran Partclone

Uruchom stację ponownie z sieci. Podczas [przechwytywania](screens/partclone-capture.png) i [przywracania](screens/partclone-deploy.png) zobaczysz postęp, prędkość przetwarzania danych partycji i przewidywany czas do końca. Kompresja i buforowanie wpływają na różnicę między wskazaniem Partclone a obciążeniem sieci. Na małych konsolach pozostaje widok tekstowy.

Podczas Capture wiersz `Zstd 3 x5` oznacza poziom kompresji 3 i pięć wątków. Obok widać prędkość łącza karty klienta w Mb/s, jeśli zgłasza ją sterownik. Przy poziomach 1–3 klient może użyć do ośmiu wątków, zależnie od procesora i dostępnej pamięci. Nowe obrazy Partclone używają sum XXH64. Starsze obrazy CRC32 nadal można odtwarzać. Serwer sprawdza pliki za pomocą SHA-256.

Porównuj średnią z Partclone dla tej samej partycji i kierunku kopiowania. Pomnóż MB/s przez 0,06, aby uzyskać GB/min. W panelu wartość przy zadaniu Capture dotyczy przesyłanych danych po kompresji. Jeśli łącze ma zapas, porównaj poziomy 3 i 1 w **Obrazy dysków → Kompresja ZSTD**. Niższy poziom może zwiększyć rozmiar obrazu i wydłużyć transfer przy zajętym łączu.

Przy przechwytywaniu klient ponawia potwierdzenie zadania po przejściowych błędach sieci. Jeśli po około 90 sekundach nadal nie ma odpowiedzi, przerywa operację. Jawna odmowa serwera zatrzymuje zadanie od razu. Przywracanie nadal zatrzymuje się po dwóch kolejnych błędach łączności. Po przerwaniu przechwytywania sprawdź stan zadania w panelu i zleć je od początku.

### Kolejka zadań w wersji źródłowej

W widoku **Zadania** najpierw pojawiają się operacje w toku, potem oczekujące i zakończone. Wyszukaj komputer, MAC, nazwę obrazu albo dokładny numer zadania, np. `#7`. Filtry obejmują wszystkie otwarte zadania oraz 100 ostatnich wpisów. **Wyczyść zakończone** usuwa z całej bazy historię zadań ukończonych, nieudanych i anulowanych, również poza tym widokiem.

* **Capture** pokazuje ilość danych odebranych dla bieżącego pliku i prędkość po kompresji. Przy zmianie partycji licznik pliku zaczyna od zera. Postęp kopiowania bloków sprawdzisz na ekranie Partclone.
* **Deploy przez unicast** liczy procent i przewidywany czas transferu dla sumy skompresowanych partycji. Po przesłaniu danych komputer może jeszcze kończyć zapis. Poczekaj na stan **Ukończone**.
* **Multicast** ma osobną zakładkę z prędkością nadawcy, podziałem na partycje i stanem odbiorców. Przełącznik MB/s i GB/min zapamiętuje preferencję w przeglądarce.

## Spójny adres IP i HTTPS

Klucze `listen_addr` oraz `public_url` w `/etc/mist/config.json` muszą opisywać ten sam port. Dla portu 8081 przykładowa para to `":8081"` i `"http://192.0.2.10:8081"`. Podstaw własny adres. Sprawdź nadpisania środowiskowe `MIST_PUBLIC_URL` i `MIST_LISTEN_ADDR`. Przy bezpośrednim HTTPS ustaw `tls_cert`, `tls_key`, port i adres `https://`. Zweryfikuj nazwę lub IP w SAN oraz zaufanie do CA w iPXE i Alpine. Prywatne CA mogą wymagać przebudowania obu klientów. HTTP nie chroni zawartości ani danych logowania na łączu.

Przy zmianie IPv4 zaktualizuj system operacyjny, `public_url`, `pxe_interface` oraz szkolny next-server. Sprawdź również `mcast_interface` i zapisane w GUI ustawienia multicastu. Usługa Mist generuje `mist.ipxe` na starcie. Dla instancji `mist-pxe` wygeneruj konfigurację z tego samego JSON. Po zatrzymaniu zadań wykonaj jako root

```sh
set -eu
cd /etc/mist
mist -config /etc/mist/config.json network >pxe.conf.new
dnsmasq --test -C /etc/mist/pxe.conf.new
cp -p pxe.conf pxe.conf.previous
mv pxe.conf.new pxe.conf
systemctl restart mist
systemctl restart mist-pxe
```

W instalacji korzystającej z odrębnego szkolnego dnsmasq przejrzyj wygenerowaną treść i zachowaj własną usługę. Nie uruchamiaj drugiej instancji na zajętym porcie. Zmiana URL w panelu nie aktualizuje sprzętu, dzierżaw ani konfiguracji zewnętrznego DHCP.

## Konfiguracja Mist w wersji źródłowej

W sekcji **System** wybierz **Konfiguracja Mist**. Na stronie głównej sprawdzisz wersję serwera, stan usług i adresy interfejsów sieciowych.

- **Ustawienia Mist** zawierają rozwijane sekcje. Użyj przycisku **Rozwiń wszystko**, aby przejrzeć wszystkie parametry.
- **Sieć i DHCP** pokazuje tryb DHCP zapisany w konfiguracji Mist, interfejs, katalog TFTP oraz rozmiary i daty plików rozruchowych. Przy zewnętrznym DHCP sprawdź opcje rozruchowe w OPNsense. Obecność pliku na serwerze nie potwierdza jego pobrania przez komputer.
- **Magazyn obrazów** pokazuje wolne miejsce i liczbę definicji obrazów. Przycisk **Dodaj magazyn** podłącza istniejący pusty katalog. Dla nowego dysku najpierw sprawdź montowanie.
- **Ostatnie błędy zadań** pozwalają wyszukać komunikat z ostatnich zadań po komputerze, obrazie, treści błędu lub numerze zadania.
- W **Menu PXE** wybierz widoczne pozycje i użyj strzałek w podglądzie, aby zmienić ich kolejność. Kliknij **Zapisz menu PXE**. W sekcji **Zapisany skrypt iPXE** sprawdzisz wynik.
- Administrator może też zarządzać kontami i sprawdzać aktualizacje. Konto tylko do odczytu ma dostęp do strony głównej, podglądu menu PXE i dziennika zdarzeń.

Przełączanie zakładek w obrębie konfiguracji zachowuje niezapisane zmiany formularzy ustawień serwera i PXE. Przed opuszczeniem konfiguracji zapisz każdy formularz osobno.

### Ustawienia dla pracowni

- **Rejestracja i inwentaryzacja** pozwala dopuścić wszystkie komputery, odświeżać dane tylko znanych komputerów lub wyłączyć rejestrację przez PXE. Po zarejestrowaniu pracowni możesz wybrać drugą opcję. Identyfikacja komputera po MAC nie zastępuje hasła do wdrożeń. Szybka rejestracja uzupełnia początek nazwy (1–9 znaków) o sześć ostatnich znaków adresu MAC.
- **Rozruch UEFI** określa domyślny system po wykryciu obu programów rozruchowych. Indywidualny wybór w edycji komputera ma pierwszeństwo.
- **Przechwytywanie i kompresja** ustawia system, tablicę partycji i poziom Zstandard dla nowych definicji obrazów. Aby sprawdzić szybkość przechwytywania na poziomie 1 dla istniejącego obrazu, zmień poziom w edycji tego obrazu.
- **Wake-on-LAN** określa adres rozgłoszeniowy dla pakietów UDP na port 9. Osobny adres rozgłoszeniowy w starszej konfiguracji sali zachowuje pierwszeństwo.
- **Ustawienia multicast** pozwalają wybrać m.in. grupę z zakresu 239.0.0.0/8 i limit przepływności. Przy uruchamianiu z zakładki Komputery domyślnie wymagane są wszystkie zaznaczone stanowiska. Po wybraniu startu z minimum sprawdź liczbę odbiorców w formularzu sesji. Po upływie czasu oczekiwania przesyłanie może ruszyć bez części grupy.
- **Bezpieczeństwo logowania** ustawia czas nowych sesji panelu od 1 do 168 godzin. Domyślnie to 24 godziny.
- **Import i eksport ustawień** przenosi 15 zapisanych parametrów między serwerami. Eksport pomija adres serwera, interfejs, menu PXE, konta, hasła i obrazy. Pełną kopię bazy danych wykonuj osobno. Po imporcie JSON przejrzyj różnice i wybierz **Wczytaj do formularza**. Sprawdź adresy rozgłoszeniowe i kliknij **Zapisz ustawienia**.

## Krótkie menu PXE i wdrażanie grupowe

Na UEFI x64 domyślne menu obejmuje rozruch systemu, **Deploy image** i **Quick host registration**. W **Menu PXE** możesz włączyć **Capture image**. Hasło wpisujesz po wybraniu operacji. Po upływie czasu oczekiwania komputer uruchamia się z dysku. Aby przywrócić diagnostykę i ręczne dołączenie do sesji multicast, zaznacz **Menu PXE → Menu rozszerzone** i zapisz ustawienia. Własne tło PNG zastępuje domyślne tło z logo Mist.

1. W zakładce **Komputery** zaznacz komputery, kliknij **Nowa grupa**, podaj nazwę i wybierz **Zapisz grupę**. Komputer może należeć do kilku grup. Usunięcie grupy pozostawia komputery i ich zadania.
2. Wybierz grupę na liście. Sprawdź filtr wyszukiwania. Przyciski **Wdróż na grupie** i **Multicast** obejmują tylko aktywne komputery pasujące do filtra. Dla pojedynczego komputera kliknij **Wdróż** w jego wierszu.
3. Wybierz obraz, sprawdź nazwy komputerów i ustawienie wybudzania. Potwierdź nadpisanie dopiero po sprawdzeniu listy. Do przechwytywania wybierz jeden komputer źródłowy.

### Czarny ekran po wybraniu rejestracji UEFI

Sprawdź w **Komputery** adres MAC z menu PXE. Przy braku konsoli ekran może pozostać czarny, choć rejestracja zakończyła się poprawnie. Ręczne **Dodaj komputer** z nazwą i adresem MAC karty Ethernet tworzy wpis bez inwentaryzacji.

Dla standardowego klienta z wydania `lab-a4936e4` na serwerze Debian 13 amd64 można użyć jądra Debiana z obsługą konsoli EFI. Zaplanuj przerwę w rozruchach i zadaniach. Zmiana dotyczy **wszystkich klientów PXE**. W katalogu aktualnego klonu wykonaj jako root

```bash
apt install cpio xz-utils zstd kmod
bash scripts/pxe-uefi.sh
```

Skrypt kopiuje bieżące jądro z `/boot`, wybiera sterowniki z pasującego katalogu modułów i dodaje je do klienta Mist. Zachowuje oryginalną parę plików w `/var/backups/mist-pxe-uefi`. Usługa Mist, system serwera, iPXE i DHCP pozostają bez zmian. Najpierw uruchom jedną stację bez zadań i wybierz **Quick host registration**. Sprawdź komunikat **Registration successful** i adres MAC w panelu. Jeśli rozruch zatrzyma się, zanotuj ostatni komunikat i etap (pobieranie jądra, wykrywanie sprzętu, DHCP, inwentaryzacja lub żądanie rejestracji). Przed obrazowaniem sprawdź, czy wykryto właściwy dysk i kartę sieciową.

Polecenie `bash scripts/pxe-uefi.sh --restore` cofa zmianę. Aktualizator z gałęzi `main` zachowuje zweryfikowany zestaw UEFI. Kopia jądra PXE nie aktualizuje się sama po aktualizacji Debiana. Aby zastosować nowsze jądro, po restarcie serwera przywróć oryginały i powtórz procedurę.

### Windows i Ubuntu na UEFI x64

Po aktualizacji uruchom **Quick host registration** z menu PXE na każdym stanowisku, aby odświeżyć wykrywanie. Mist odczytuje katalogi na partycjach EFI dysków wewnętrznych bez zapisywania zmian. W panelu **Komputery → Edytuj komputer → Rozruch UEFI** wybierz domyślny system i zapisz ustawienia. Wybór obowiązuje przy starcie z PXE, gdy domyślną akcją jest rozruch lokalny. Zadania z kolejki zachowują pierwszeństwo.

Na komputerze z dwoma systemami tryb automatyczny uruchamia Windows. Jeśli wykryto wyłącznie Ubuntu, uruchamia Ubuntu. Bez danych o programach rozruchowych menu udostępnia obie opcje. Klawisze strzałek i Enter pozwalają wybrać system jednorazowo. Domyślne odliczanie trwa 5 sekund. Ustawiony wcześniej czas pozostaje bez zmian.

* **Boot Windows 11** uruchamia `\EFI\Microsoft\Boot\bootmgfw.efi`.
* **Boot Ubuntu Desktop** uruchamia `\EFI\ubuntu\shimx64.efi`. W razie niepowodzenia próbuje `\EFI\ubuntu\grubx64.efi`. Dalszym startem zarządza lokalny GRUB.

Nazwy opisują typową konfigurację pracowni. Pliki EFI nie potwierdzają wersji ani edycji systemu i mogą pozostać po jego usunięciu. iPXE wyszukuje pierwszy pasujący plik na dyskach widocznych dla UEFI. Odłącz zbędne nośniki rozruchowe. Ustawienie nie zmienia kolejności startowej w firmware ani konfiguracji GRUB. Przy braku programu rozruchowego menu wraca bez odliczania. W trybie BIOS Mist nadal wybiera dysk `0x80`.

Jeśli DHCP wskazuje już `snponly-usb.efi`, także na serwerze `lab-6bd66fd` wystarczy zaktualizować ten plik. Wykonaj poniższe polecenia jako root z katalogu repozytorium, gdy inne stacje nie pobierają pliku. Zmiana dotyczy wszystkich stacji używających tej nazwy. Ustawienia DHCP, jądro klienta oraz initramfs pozostają bez zmian.

```bash
git pull --ff-only &&
sha256sum -c client/ipxe/prebuilt/SHA256SUMS &&
install -m 0644 -b -S .prev client/ipxe/prebuilt/snponly-usb.efi /var/lib/mist/tftp/snponly-usb.efi
```

Aby cofnąć ostatnią podmianę, wykonaj `mv /var/lib/mist/tftp/snponly-usb.efi.prev /var/lib/mist/tftp/snponly-usb.efi`. Jeśli ręczny rozruch przez **Windows Boot Manager** w menu płyty też zawodzi, sprawdź stan partycji EFI i wpisu startowego Windows.

### Klawiatura USB w menu UEFI

Jeśli licznik odlicza, ale strzałki nie działają, podłącz zwykłą przewodową klawiaturę bezpośrednio do tylnego portu USB przed włączeniem komputera. Jeśli zatrzymał się też licznik, sprawdź najpierw menu tekstowe. W **Menu PXE** wyłącz na czas testu **Pokaż tło PNG 1024 × 768** i zapisz ustawienia. Zmiana wyglądu obejmuje całą pracownię.

**Gdy Mist obsługuje ProxyDHCP na Debianie**, możesz sprawdzić klawiaturę na jednym komputerze bez zmiany ustawień routera. Poczekaj na zakończenie innych transferów TFTP. Skrypt restartuje usługę `mist-pxe` na początku i na końcu próby. Wybierz komputer z wbudowaną kartą Ethernet bez oczekujących zadań. Plik EFI jest niepodpisany i może przejąć kontroler USB.

```bash
sudo bash scripts/pxe-usb-test.sh
```

Podaj adres MAC przewodowej karty sieciowej. Pozostaw terminal otwarty, uruchom komputer przez PXE i sprawdź strzałki. Naciśnij Enter na serwerze, by przywrócić konfigurację. Plik `snponly-usb.efi` pozostanie w katalogu TFTP. Skrypt wymaga standardowych reguł ProxyDHCP instalatora. Jeżeli serwer straci zasilanie w trakcie testu, sprawdź `/etc/mist/pxe.conf` i kopię zapasową, której ścieżkę wypisał skrypt.

Dla UEFI x64 z zewnętrznym DHCP i TFTP można przetestować [wariant z obsługą USB](../../client/ipxe/prebuilt/README.md). Użyj stacji bez oczekujących zadań, z wbudowaną kartą Ethernet. Ten plik EFI jest niepodpisany i może przejąć kontroler USB, co może zakłócić pracę innych urządzeń USB. W aktualnym klonie repozytorium na serwerze Mist wykonaj poniższe polecenia. Jeśli zmieniono katalog TFTP, dostosuj ścieżkę.

```bash
sha256sum -c client/ipxe/prebuilt/SHA256SUMS &&
sudo install -m 0644 client/ipxe/prebuilt/snponly-usb.efi /var/lib/mist/tftp/snponly-usb.efi
```

W DHCP zapisz dotychczasową nazwę pliku startowego. Tylko dla testowego adresu MAC ustaw nazwę pliku UEFI x64 na `snponly-usb.efi`. Pozostaw dotychczasowy adres serwera TFTP. Jeśli DHCP pozwala zmienić plik wyłącznie dla całej sieci, użyj odizolowanej sieci testowej. Uruchom komputer przez PXE i sprawdź strzałki. Aby cofnąć test, przywróć poprzednią nazwę pliku w DHCP i ponów rozruch.

## Obrazy i magazyny

**Dołączenie nowego dysku lub katalogu w panelu**

1. Zamontuj dysk na stałe na serwerze Mist. Sprawdź urządzenie i punkt montowania poleceniem `findmnt -T /mnt/mist-ssd`, podstawiając własną ścieżkę. Upewnij się, że wynik wskazuje właściwy dysk. Sam katalog na dotychczasowym dysku współdzieli z nim wolne miejsce.
2. W **Obrazy dysków → Dodaj magazyn** podaj unikalną nazwę, np. `ssd-2`, i istniejący pusty katalog pod `/mnt`, `/srv` lub `/media`. Nie używaj dowiązań symbolicznych. Mist dopuszcza systemowy katalog `lost+found`.
3. Kliknij **Podłącz magazyn**. Mist sprawdzi możliwość zapisu i tworzenia twardych dowiązań, zapisze znacznik `.mist-volume` i zaktualizuje konfigurację. W **Nowy obraz** wybierz nową lokalizację. Restart nie jest potrzebny. Panel nie formatuje ani nie montuje dysków i nie przenosi istniejących obrazów.

### Szybszy start wdrożenia grupowego w wersji źródłowej

Po restarcie serwera pierwsze żądanie sprawdza sumy kontrolne plików obrazu. Kolejne komputery czekające na ten sam plik korzystają z wyniku wspólnego odczytu. Każda kontrola nadal porównuje wynik z sumą zapisaną w manifeście, jeśli jest dostępna. Ręczna weryfikacja wymusza ponowne odczytanie danych. Przy dużych obrazach warto zakończyć ją przed uruchomieniem pracowni. Nie trzeba ponownie przechwytywać obrazów ani zmieniać ustawień klientów. [Pomiary i procedura testowa](validation.md#weryfikacja-obrazu-przed-deploy).

**Zasady przechowywania i konfiguracja ręczna**


* Do klonowania wymagany jest dokładnie jeden zapisywalny lokalny dysk stały, bez zamontowanych systemów plików. Odłącz pozostałe nośniki danych na czas próby. Przed wyborem obrazu porównaj model, rozmiar i MAC z inwentaryzacją. Sprawdź dodatkowo szyfrowanie, stan hibernacji i klucze odzyskiwania Windows.
* Capture używa formatu Mist. Zapisuje tablicę sfdisk, metadane, strumienie Zstd i SHA256 do osobnego katalogu `.mist-<id obrazu>-<id zadania>`. Po weryfikacji baza wskazuje nową generację. Nie usuwaj ukrytych katalogów. Przenoś je wraz z bazą. Niepełne generacje pozostają do ręcznej inspekcji. Do sprawdzenia powiązań wykorzystaj `SELECT id,slug,volume,json_extract(manifest_json,'$.generation') FROM images` na kopii bazy.
* W Images uruchom Verify przed rozesłaniem. Starsze manifesty bez zapisanych skrótów pozwalają sprawdzić format i rozmiar. Nie potwierdzają historycznej integralności. Po zmianie generacji wykonaj odtworzenie próbne na zapasowym komputerze. Ochrona obrazu blokuje kolejny Capture i usunięcie definicji. Usunięcie definicji może usunąć powiązaną historię, a dane na dysku pozostają.
* Pełny Deploy odrzuca mniejszy dysk lub inny rozmiar sektora logicznego. Automatyczny wzrost dotyczy ostatniej fizycznej partycji GPT oznaczonej jako rozszerzalna. Klient sprawdza ext2/3/4 albo NTFS. Nie pomija partycji Recovery w celu rozszerzenia wcześniejszego woluminu. Dla Windows rozpocznij od obrazu fixed. Nie ma zmniejszania ani przenoszenia partycji.
* Single partition wymaga istniejącej partycji o zgodnym numerze, typie, systemie plików, rozmiarze i sektorze. Nie odtwarza tablicy, plików EFI innych partycji ani wpisów firmware. Anulowanie po rozpoczęciu zapisu może pozostawić niekompletny system. Nie uruchamiaj go przed ponownym pełnym wdrożeniem i kontrolą.
* `images_dir` wskazuje główny magazyn. Dodatkowe katalogi udostępnia opcjonalny obiekt konfiguracyjny `"storage_paths": {"lab2": "/srv/mist-lab2"}`. Po potwierdzeniu właściwego montowania zapisz w pliku `/srv/mist-lab2/.mist-volume` pojedynczą linię `lab2`. Przed zapisem potwierdź `findmnt -T /srv/mist-lab2`. Brak lub inna treść znacznika zablokuje obsługę tego magazynu. Po restarcie wybierz lokalizację podczas tworzenia obrazu. Nazwa pozostaje przypisana. Nie edytuj ścieżki bez przeniesienia zawartości. System plików musi obsługiwać twarde dowiązania i zmianę nazwy.
* Aby zmienić katalog, zatrzymaj zadania i usługę, wykonaj kopię oraz przenieś pełną zawartość np. przez `rsync -aHAX --numeric-ids /images/ /nowy-katalog/`. Sprawdź drugą przebieżką `rsync -aHAXnc`, popraw JSON i uruchom usługę. Zachowaj źródło do testu przywracania. Dla zewnętrznego montowania dodaj zależność systemd `RequiresMountsFor=` dla ścieżki. Rozbudowę dysku VM wykonaj według użytej warstwy LVM i systemu plików. Porównaj `lsblk -f`, `findmnt` i `df -h`. Panel odczyta nowy rozmiar bez reinstalacji.

## Aktualizacja istniejącej instalacji

Najpierw przeprowadź próbę na klonie serwera w odizolowanej sieci. Skopiuj też zewnętrzne magazyny. Wstrzymaj harmonogramy i timery aktualizacji, poczekaj na zakończenie zadań, w tym oczekujących, i odetnij uruchamianie nowych klientów. Wybierz równoważne polecenia OpenRC, jeśli nie używasz systemd.

Poniższy przykład zakłada domyślne ścieżki i uruchomienie powłoki roota wewnątrz rozpakowanego pakietu. Sprawdź rzeczywiste wartości w JSON. Zachowaj dotychczasowe `jwt_secret`, `agent_token`, konta, katalogi, konfigurację DHCP oraz nadpisania środowiskowe. Utwórz niezależną kopię obrazów. Sprawdź wolne miejsce w katalogu kopii.

```sh
set -eu
umask 077
sha256sum -c checksums.txt
systemctl stop mist
backup=$(mktemp -d /var/backups/mist.XXXXXXXX)
echo "$backup"
cp -a /etc/mist "$backup/config"
cp -a /usr/local/bin/mist "$backup/mist"
cp -a /var/lib/mist/tftp "$backup/tftp"
cp -a /var/lib/mist/mist.db* "$backup/"
mkdir "$backup/trial"
cp -a "$backup"/mist.db* "$backup/trial/"
./mist-server-linux-amd64 -config /etc/mist/config.json preflight "$backup/trial/mist.db"
install -m 0755 mist-server-linux-amd64 /usr/local/bin/mist
for name in snponly.efi ipxe.efi undionly.kpxe vmlinuz-mist initramfs-mist.cpio.zst
do
    install -m 0644 "$name" "/var/lib/mist/tftp/$name"
done
systemctl start mist
systemctl status mist --no-pager
```

`preflight` wykonuje migracje na wskazanym pliku. Zawsze wskazuj kopię. Stare konfiguracje mogą wymagać uzgodnienia portów, ustawienia `pxe_interface` i `pxe_mode` oraz korekty DHCP. Zrób też kopię własnych jednostek usług i plików dnsmasq. Porównaj nowe definicje z własnymi przed zmianą. Instalator nie zastępuje istniejącej konfiguracji. Zweryfikuj liczbę hostów, sal, obrazów i działanie klienta, zanim odblokujesz PXE.

Dla późniejszych zgodnych wydań z wersją `vX.Y.Z` wybierz **Konfiguracja Mist → Aktualizacje oprogramowania** albo użyj `sudo mist -config /etc/mist/config.json update`. Mechanizm wymaga nowszego stabilnego tagu w skonfigurowanym repozytorium, kanonicznych adresów GitHub, metadanych digest i zgodności z checksums.txt. Weryfikacja opiera się na zaufaniu do GitHub i wybranego repozytorium. Dodatkowo sprawdź atestację np. `gh attestation verify PLIK --repo nekusek/mist-project` dla wydań zawierających atestacje. Kompilacja dev wymaga ręcznego wdrożenia. Usługi i własne zmiany sieciowe aktualizuj oddzielnie.

Wbudowana aktualizacja blokuje nowe zadania, wykonuje kopię SQLite, konfiguracji i plików startowych w katalogu `backup-*` wewnątrz `data_dir` i testuje migracje na odrębnej kopii. Przy błędzie podmiany plików lub zlecenia restartu próbuje odtworzyć pliki. Kontroluj dziennik i `/api/v1/health` po restarcie. Brak automatycznego wycofania po późniejszym błędzie rozruchu.

**Odzyskiwanie.** Wstrzymaj PXE, zatrzymaj Mist i zachowaj osobną kopię nieudanej instalacji. Odtwórz z jednego punktu czasowego poprzedni program, zestaw TFTP, konfigurację i bazę. Przenieś na bok aktualne pliki WAL/SHM przed odtworzeniem. Przy kopii wykonywanej na zimno przywróć pasujące pliki poboczne, przy kopii VACUUM użyj samodzielnego pliku bazy. W kopii wbudowanej plik programu nazywa się `mist-server-linux-amd64` lub odpowiednio arm64. Przywróć tryby 0755 dla programu, 0644 dla plików TFTP i 0600 dla JSON. Nie kasuj magazynów. Sprawdź integralność bazy, adresy i generacje przed ponownym uruchomieniem. Gdy po przerwanym procesie utrzyma się `update_lock`, najpierw ustal stan plików i upewnij się, że nie działa żadna aktualizacja. Udany start docelowej wersji zwalnia jej blokadę.

## Wybór dysków

Wydanie `lab-a5dcb3b` zawiera wybór dysków. Jeśli masz starszą wersję, zaczekaj na zakończenie zadań i rozruchów PXE. W katalogu repozytorium na gałęzi main wykonaj jako root

```bash
git pull --ff-only
bash install.sh --update
```

Instalator pobiera serwer i klienta PXE, sprawdza sumy kontrolne, tworzy kopię bazy i plików oraz restartuje Mist. Zachowuje zweryfikowane jądro i sterowniki z `pxe-uefi.sh`. Po aktualizacji odśwież panel.

W **Komputery → Edytuj komputer → Dyski do obrazowania** wybierz dysk źródłowy dla Capture i dysk docelowy dla Deploy. Możesz wskazać ten sam nośnik w obu polach. Porównaj model, pojemność i numer seryjny. **Przywracanie nadpisuje dane na wskazanym celu.** Zapisz ustawienia przed utworzeniem zadania. Każdy odbiorca grupy i multicastu używa własnego celu.

Automatyczny wybór działa przy jednym zapisywalnym dysku stałym. Jeśli brakuje listy dysków, wykonaj szybką rejestrację w PXE. Ręczny wybór wymaga unikalnego dopasowania numeru seryjnego, modelu i pojemności. Po wymianie dysku odśwież rejestrację i wybierz nowy nośnik. Klient zatrzyma zadanie, jeśli nie znajdzie wskazanego dysku lub wykryje kilka dopasowań. Szczegóły błędu sprawdzisz w zadaniach.
