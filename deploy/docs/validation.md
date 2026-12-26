# Raport z laboratorium Mist

Punkt wyjścia to `9cbc5e5`. Pomiary dotyczą odizolowanych maszyn testowych. Nie instalowano usług w szkolnej sieci ani nie publikowano wydania.

## Wykonane próby

| Obszar | Wynik i granice |
|---|---|
| Serwer i API | Weryfikacja modułów, go vet i 14 testów Go z detektorem wyścigów przeszły. Obejmują m.in. sesje i role, odmowę zapisu z obcego origin, jednorazowe przejęcie zadania, blokady obrazów, kierunek transferu, niewłaściwy slug, odłączenie woluminu, zmianę danych przy identycznym rozmiarze i anulowanie. Test udpcast przesłał strumień lokalnie przez prawdziwe programy. |
| Migracja i aktualizacja | Migracja bazy z wersji 2 zachowała przykładowy wpis hosta. Test aktualizatora wykonał migrację na kopii za pomocą skompilowanego programu testowego. Sprawdził blokadę przy oczekującym zadaniu, odrzucenie niewłaściwego źródła i naruszonego SHA256, backup, wycofanie plików po błędzie restartu i udaną ścieżkę podmiany. Odpowiedzi HTTP wydania i restart usługi były kontrolowane przez test. |
| Klient | Skompilowano Linux 6.12.123, iPXE z rewizji `486841fd375ae5c00b1afab2c68fec7b99a22709` i initramfs Alpine 3.23 około 20,5 MiB. Zweryfikowano sumę archiwum jądra, wymagane flagi, moduł r8169, alias PCI 10ec:8126 i deklaracje firmware rtl8126a-2/3. Oba pliki Zstd z linux-firmware-rtl_nic 20251125-r1 przeszły kontrolę dekompresji i znajdują się w końcowym archiwum. Obecność plików wymaga jeszcze potwierdzenia załadowania na sprzęcie. |
| BIOS i UEFI | SeaBIOS i OVMF pobrały przez TFTP odpowiednio undionly.kpxe oraz snponly.efi i wyświetliły graficzne menu z API na porcie 18080. Dowody są w [BIOS](screens/bios.png) i [UEFI](screens/uefi.png). ipxe.efi skompilowano. Nie sprawdzono jego rozruchu, Secure Boot ani wymuszonego braku grafiki. |
| Rejestracja i dwie karty | Klient z dwiema emulowanymi E1000 i odłączonym drugim łączem uzyskał DHCP i zapisał dwa adresy MAC w jednym hoście. Ponowna rejestracja nie powieliła hosta. Nie mierzono negocjacji 5 GbE. |
| Capture i większy dysk | Wirtualny dysk GPT 64 MiB z dwiema partycjami ext4, Partclone 0.3.40 i Zstd. Po całodyskowym odtworzeniu na 96 MiB sprawdzono kontrolny plik, pierwszą partycję przez e2fsck oraz wzrost ostatniej partycji. |
| Jedna partycja | Po ponownym sformatowaniu pierwszej partycji przywrócono plik i sprawdzono ext4. SHA256 wszystkich bajtów poza zakresem tej partycji pozostał identyczny. Test małego celu 32 MiB zakończył zadanie błędem przed zapisem. Suma całego nośnika pozostała niezmieniona. |
| Multicast | Serwer i dwa klienty QEMU w lokalnym segmencie Ethernet. DHCP udhcpd, pobranie pierwszego programu przez HTTP, mist.ipxe przez TFTP, API i rozruch klientów, dwie bariery gotowości oraz rzeczywisty udpcast. Dwie ukończone maszyny, odczyt pliku na obu, cztery pozytywne kontrole e2fsck i powiększenie drugiej partycji na obu celach 72 MiB. |
| Anulowanie | Sesja oczekiwała na dwie stacje. Po zgłoszeniu gotowości jednej stacji anulowano sesję przez API. Oba zadania otrzymały status cancelled. Porównanie całego dysku 72 MiB z zerami wykazało brak zmian. Test nie symuluje przywrócenia danych utraconych po rozpoczęciu zapisu. |
| WWW | npm ci, kompilacja TypeScript i Vite oraz działająca aplikacja w Chromium sterowanym przez Playwright. Widoki 1920×1080, 1440×920, 1366×768 oraz 390×844, oba motywy, logowanie, nawigacja, Ctrl+K i strony administracyjne. Powtórzono z kopią historii QEMU. Brak błędów JS i nadmiarowej szerokości dokumentu. Widoczny nieudany Deploy to kontrolowany test mniejszego nośnika. [Ciemny](screens/console-dark.png), [jasny](screens/console-light.png), [magazyny na telefonie](screens/images-mobile.png). |
| Instalator | ShellCheck na poziomie warning, bash -n, dash -n, wejście z potoku bez terminala i odczyt z pseudoterminala, brakująca i zmieniona suma, wymuszone niepowodzenie curl z testowym zastępnikiem i przejście na IPv4. Sprawdzono rzeczywiste przygotowanie lokalnych plików, adres interfejsu i port 19001 w trybach external oraz proxy. Dnsmasq 2.91 zaakceptował również konfigurację odizolowanego DHCP. |

W pierwszej próbie równoczesny start dwóch klientów na laboratoryjnym TFTP nie zakończył się dla drugiego klienta. Kolejne próby korzystały z HTTP do pobrania pierwszego programu oraz osobnego potwierdzenia gotowości serwera. Skorygowano też adres używany do odczytu lokalnego ciasteczka w skrypcie laboratoryjnym. Wielu równoczesnych pobrań TFTP z docelowego dnsmasq jeszcze nie zweryfikowano.

## Powtarzanie

Przygotuj katalog `dist/lab` według [instrukcji kompilacji](operations-en.md#build-a-local-installation-set). Następnie uruchom w katalogu repozytorium

```sh
go mod verify
go vet ./internal/... ./cmd/... ./web
go test -count=1 -race -v ./internal/... ./cmd/... ./web
sh scripts/test-install.sh
shellcheck -S warning scripts/*.sh scripts/lab/*.sh client/*.sh client/*/*.sh client/initramfs/rootfs/init client/initramfs/rootfs/usr/local/bin/*
docker build -t mist-lab scripts/lab
docker run --rm --network none -v "$PWD:/source:ro" -w /source \
  -e LAB_MULTICAST=/source/scripts/lab/multicast.sh mist-lab \
  bash scripts/lab/disk.sh client/out/tftp dist/lab/mist-server-linux-amd64
```

Na maszynie z zainstalowanymi dnsmasq, iproute2, jq i udpcast można dodatkowo uruchomić `sh scripts/test-stage.sh "$PWD/dist/lab" INTERFEJS`. Podaj interfejs z przypisanym IPv4. Porty sprawdzane przez instalator muszą być dostępne. Ten test nie uruchamia serwera DHCP ani TFTP.

Skrypty QEMU korzystają z TCG. Nie wymagają KVM ani fizycznych dysków. Uruchom je tylko w odizolowanym kontenerze bez dostępu do plików prywatnych. Przy pierwszym połączeniu z lokalnym serwerem curl może odnotować chwilową odmowę, zanim serwer zacznie nasłuchiwać. Próba ma limit i jest ponawiana. Test dysków ładuje jądro i argumenty odczytane z rzeczywistej odpowiedzi iPXE bezpośrednio przez QEMU. Osobny test multicastu uruchamia maszyny przez sieć. Testy wykonano na Debianie 13 z narzędziami do budowy jądra i QEMU. Minimalny obraz CI i całą macierz dystrybucji trzeba potwierdzić na runnerach.

## Przed dopuszczeniem pracowni

1. Zweryfikuj czystą instalację, restart i rzeczywisty powrót do kopii na klonie Debiana. Oddzielnie sprawdź Ubuntu, Rocky, AlmaLinux, RHEL, Fedorę, Arch i Alpine/OpenRC. Sprawdź SELinux, firewall, ProxyDHCP z relayem, zaufanie TLS, pobrania GitHub przy awarii IPv6 i rzeczywisty restart po aktualizacji.
2. Na MSI PRO Z890-P WIFI z Core Ultra 5 245K sprawdź `lspci -nnk`, `ethtool -i`, `ethtool`, komunikaty firmware oraz identyfikację NVMe pod VMD. Powtórz dla I225/I226, starszych Realtek/Intel, AHCI, VirtIO, E1000e, VMXNET3 oraz VMware PVSCSI. Zbadaj przełączenie na szybszy NIC i opóźnienie STP.
3. Na dyskach testowych sprawdź MBR, FAT32/EFI, MSR, Recovery, NTFS, XFS, Btrfs, Windows 10/11, dual boot i rozruch po zmianie sprzętu. Testowanie samej zawartości partycji nie gwarantuje prawidłowych wpisów NVRAM, BCD ani rozruchu Windows. Nie zakładaj obsługi macierzy, wielourządzeniowego Btrfs ani szyfrowania.
4. Zmierz długie transfery dla 2, 5, 15 i pełnej liczby odbiorców. Zbadaj wolnego klienta, utratę łącza podczas zapisu, równoległe sesje, IGMP i routing między VLAN-ami. Porównaj skompresowane bajty na sekundę, retransmisje, odrzucenia i czas od startu do końca na najwolniejszym stanowisku. Wynik małego testu ext4 nie jest benchmarkiem.
5. Zaplanuj odrębny projekt zaufanego agenta z bezpiecznym wydawaniem i unieważnianiem tożsamości przed wykonywaniem skryptów, Snapinów, zmian nazw i dołączaniem do AD. Wiele fizycznych dysków wymaga stabilnego mapowania celu i kontroli każdej pary źródło–cel. Obecna wersja odrzuca wieloznaczny wybór.

## Weryfikacja obrazu przed Deploy

Porównanie z wersją `bdf9588` na Linux amd64 z Go 1.26.12 i limitem dwóch rdzeni. Oba warianty uruchamiano naprzemiennie w losowej kolejności z tymi samymi testami. Plik 128 MiB znajdował się w tmpfs. Wyniki to mediany z pięciu serii.

| Próba | Przed | Po |
|---|---:|---:|
| Pierwsza weryfikacja SHA256, jeden klient | 135 ms | 138 ms |
| Pierwsza weryfikacja tego samego pliku, 8 klientów jednocześnie, czas do zakończenia wszystkich żądań | 542 ms | 130 ms |
| Wysłanie 128 MiB przez HTTP/1.1 na localhost, jeden klient | 71 ms | 67 ms |

Największa różnica dotyczy wspólnej weryfikacji. W próbie jednego klienta różnice były niewielkie względem rozrzutu pomiarów. Każda próba SHA256 zaczyna od pustej pamięci podręcznej Mist. System operacyjny ma już dane w RAM. Test HTTP przechodzi przez serwer, autoryzację zadania i odczyt pliku. Pomiar pomija dekompresję, Partclone i zapis na dysku klienta. Nie można z niego wyliczyć czasu przywracania pracowni.

Po zbudowaniu panelu uruchom w katalogu repozytorium poniższe polecenia. Do odtworzenia warunków testu ustaw TMPDIR na zapisywalny katalog w tmpfs z odpowiednią ilością miejsca.

```sh
go test -run '^$' -bench '^BenchmarkColdDigest$' -benchtime=2x -count=5 ./internal/storage
go test -run '^$' -bench '^BenchmarkDeployHTTP$' -benchtime=10x -count=5 ./internal/api
```

W pracowni porównuj ten sam obraz i sprzęt. Zmierz osobno czas od rozpoczęcia zadania do startu Partclone i czas do zakończenia całego wdrożenia. Odróżnij pierwszy start po restarcie Mist od kolejnych wdrożeń. Porównuj unicast z unicastem oraz multicast z multicastem przy tej samej liczbie odbiorców.
