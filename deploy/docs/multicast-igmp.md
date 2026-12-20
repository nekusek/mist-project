# Sieć PXE i multicast w pracowni

## Najpierw jeden VLAN

Zacznij od dwóch komputerów i przełącznika w wydzielonej sieci. Użyj jednego serwera DHCP. Przed testem zanotuj wersje firmware, VLAN, port fizyczny, prędkość, MTU, adres grupy i parę portów. Zmiany w Cisco, Proxmox i VMware wykonuje administrator sieci po uzgodnieniu okna serwisowego.

| Ruch | Kierunek i przeznaczenie |
|---|---|
| UDP 67/68 | Klient i istniejący DHCP. Mist odpowiada na 67 wyłącznie w trybie proxy lub dhcp |
| UDP 4011 | Usługa PXE w wariancie proxy |
| UDP 69 i uzgodniony TID | Pobranie programu rozruchowego oraz mist.ipxe przez TFTP. Sprawdź obsługę powiązanych odpowiedzi przez firewall |
| TCP 80 lub skonfigurowany port | Panel, WebSocket, API, jądro, initramfs i obrazy HTTP(S) |
| IGMP, protokół IP 2 | Zapytania, raporty i opuszczanie grup IPv4 |
| UDP 9000–9099 | Domyślnie 50 par portów udpcast. Sprawdź obie strony i ruch zwrotny |
| UDP 9 | Wake-on-LAN do wskazanego adresu rozgłoszeniowego |

Ogranicz dostęp do zaufanych podsieci. Oddziel panel administracyjny regułami dostępu, a interfejsy trunk ogranicz do potrzebnych VLAN-ów. Transmisja udpcast nie szyfruje zawartości ani nie potwierdza tożsamości odbiorcy. Osoba z dostępem do segmentu może odbierać obraz. Nie umieszczaj w obrazach kluczy, tokenów rejestracji, haseł domenowych ani danych uczniów.

## Rozruch

* W trybie `external` szkolny DHCP podaje IPv4 serwera TFTP w polu next-server/siaddr. Dopasuj plik startowy do architektury z opcji 93. Dla BIOS x86 wybierz `undionly.kpxe`, dla UEFI x64 zwykle kod 7 lub 9 i `snponly.efi`. W razie problemu z firmware SNP wypróbuj `ipxe.efi`. Sprawdź rzeczywiste wartości opcji w kliencie. Nie kieruj maszyn ARM lub UEFI IA32 do obrazu x64.
* W `proxy` DHCP nadal przydziela adresy. Proxy dostarcza opcje startowe. Sprawdź konflikty z WDS, innymi proxy oraz obsługę relaya w każdym VLAN-ie. Lokalny wpis proxy nie obejmuje automatycznie zdalnych podsieci.
* W `dhcp` Mist wydaje dzierżawy tylko po podaniu puli i potwierdzeniu. Ten wariant służy odizolowanej sieci na tym samym łączu. Nie ogłasza routera ani DNS. Lokalna kontrola portu 67 nie wykrywa innego serwera DHCP na przełączniku.
* Wbudowany skrypt iPXE ponawia DHCP i ładuje `mist.ipxe` z TFTP. Ten plik kieruje na `public_url`. Awaryjne połączenie HTTP używa portu 80. Przy porcie niestandardowym, HTTPS albo niedostępnym HTTP wymagany jest poprawny plik TFTP. Zmiana IP wymaga także aktualizacji zewnętrznego DHCP.
* Na komputerze z dwiema kartami Linux preferuje aktywny BOOTIF. Po okresie na negocjację sprawdza pozostałe karty według prędkości. Klient testuje osiągalność API. Przy braku odpowiedzi sprawdź stan carrier, sterownik, dzierżawę, reguły NAC i czas przejścia STP do forwarding. PortFast dotyczy portów końcowych dopuszczonych przez politykę sieci.

## Uruchomienie sesji

1. Zweryfikuj obraz SHA256, wybór dysku i kopie danych docelowych. W Hosts zaznacz uczestników lub wybierz operację multicast dla całej sali. Wpisz nazwę i wybierz interfejs serwera z adresem IPv4 i obsługą multicast. Włącz WoL tylko na przygotowanych stacjach.
2. Przydziel grupę z administracyjnego zakresu 239.0.0.0/8 zgodnie z lokalnym planem. W jednym VLAN-ie ustaw TTL 1. Dla równoległych sesji użyj różnych grup i automatycznego wyboru portów. Podany ręcznie parzysty port musi należeć do skonfigurowanego zakresu, wraz z kolejnym portem UDP.
3. Ustaw minimalną liczbę odbiorców i czas oczekiwania z zapasem na start najwolniejszego stanowiska. Serwer czeka na wszystkie wybrane maszyny lub na upływ limitu przy spełnionym minimum. Po zamknięciu zapisów spóźnione stacje otrzymają błąd. Następne partycje wymagają gotowości całej przyjętej grupy.
4. Metadane, autoryzacja i meldunki używają HTTP(S). Dane partycji są wysyłane skompresowane przez udpcast. Każdy klient dekompresuje strumień lokalnie. Sprawdź status każdego hosta i wynik faktycznego rozruchu systemu docelowego.

## Pomiary i diagnoza

W Tasks & Multicast sprawdź obecność programu udp-sender, stan interfejsu, prędkość, odrzucenia TX i członkostwa widoczne na Linuksie. Tabela IGMP serwera nie wystarcza do ustalenia stanu przełączników. Wykres ogólny mierzy RX + TX, a sesja mierzy postęp przesyłania skompresowanych danych. Nie mnoż prędkości nadawcy przez liczbę odbiorców przy ocenie łącza serwera. Brak licznika retransmisji oznacza brak pomiaru. Procent utraty pakietów wymaga niezależnego pomiaru.

Przykładowe polecenia tylko do odczytu, zależne od modelu Cisco i wersji IOS. Zastąp 120 i nazwy interfejsów identyfikatorami swojej pracowni.

```text
show vlan brief
show interfaces trunk
show interfaces counters errors
show ip igmp snooping vlan 120
show ip igmp snooping groups vlan 120
show ip igmp snooping querier
show ip igmp groups
show ip mroute
show ip pim neighbor
```

Przy IGMP snooping sprawdź obecność aktywnego queriera w danym VLAN-ie, cykliczne zapytania i raporty członkostwa. Obserwuj wpisy dłużej niż czas ich starzenia. Po wygaśnięciu wpisu przełącznik może zalewać VLAN lub odrzucać ruch. Zweryfikuj porty mrouter oraz limity storm control. Immediate Leave można rozważyć wyłącznie na porcie pojedynczego odbiorcy. Za uplinkiem, punktem dostępowym albo hypervisorem może być wielu odbiorców tej samej grupy.

Na Proxmox sprawdź most, port maszyny, VLAN-aware, tag/PVID i uplink fizyczny.

```sh
bridge vlan show
bridge -d link show
bridge mdb show
ip -details link show vmbr0
ip -s link show
cat /sys/class/net/vmbr0/bridge/multicast_snooping
cat /sys/class/net/vmbr0/bridge/multicast_querier
```

Porównaj członkostwa MDB na urządzeniach tap i na uplinku z tabelą Cisco. Sprawdź reguły firewalla VM i hosta. Na VMware porównaj VLAN port group, ustawienia multicast vSwitch/vDS, uplinki i odrzucenia. Na obu platformach sprawdź kolejki vNIC, obciążenie vCPU, opóźnienie datastore i ewentualny limit ruchu VM.

Przy routingu multicast potrzebne są właściwe trasy grup, RPF i obsługa członkostw po obu stronach. Sprawdź PIM, RP dla ASM, granice administracyjne i ACL z zespołem sieci. TTL musi przekroczyć liczbę hopów L3. Samo zwiększenie TTL nie tworzy trasy. Dla WoL między VLAN-ami preferuj lokalny przekaźnik z kontrolą dostępu.

| Objaw | Co porównać |
|---|---|
| Unicast szybki, multicast wolny już na dwóch hostach | Użyj tego samego obrazu, sprawdź ścieżkę nadawcy i odbiorników, duplex, błędy CRC, odrzucenia, limity multicast i CPU dekompresji |
| Spadek po dołączeniu konkretnej stacji | Porównaj prędkość jej portu, sterownik, dysk i retransmisje. Grupuj podobne stacje. Testuj malejące limity, np. 600m na wspólnym 1 GbE |
| Sesja staje po kilku minutach | Sprawdź queriera i starzenie IGMP/MDB, dostępność HTTP heartbeat, czas odpowiedzi storage i reguły UDP |
| Brak startu kolejnej partycji | Porównaj gotowość każdego klienta, stan Partclone, miejsce na dysku i porty odbiorników. Sprawdź dziennik serwera |
| Po restarcie pozostało zadanie | Sprawdź historię i procesy. Restart oznacza przerwanie sesji. Zweryfikuj nośnik i zacznij nowe wdrożenie po usunięciu przyczyny |

Do korelacji czasu użyj `journalctl -u mist -u mist-pxe`, `ip -s link`, `ethtool -S` i `ss -lunp`. Przechwytuj wyłącznie niezbędne metadane w autoryzowanej sieci testowej. Nie udostępniaj logów z parametrami startowymi lub treści odpowiedzi PXE.
