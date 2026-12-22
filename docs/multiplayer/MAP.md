# Kestrel Terminal 경쟁 맵

`prototype/multiplayer`의 V6 arena는 중앙 컨테이너 야드와 외곽 경쟁 구역을 합친 약 240×240m 플레이 영역이다. 기존 80×80m 중앙 전투장은 유지하면서 Drydock, Fuel Farm, Relay Station, Quarry Camp 네 개의 외곽 POI를 추가해 장거리 이동·엄폐 교전·차량 이동 공간을 분리했다.

경계는 동적 길이의 3~4단 컨테이너 벽으로 닫히며, 중앙과 외곽 POI에는 충돌 박스와 2m 셀 NavGrid가 함께 생성된다. 플레이어 스폰 24개, 외곽 소품, health·armor·ammo 루팅 위치를 맵 전체에 분산했다. 서버 pose 좌표 검증도 현재 범위보다 넓은 좌표를 허용하므로 이 단계의 월드 좌표를 relay할 수 있다.

현재 단계에서 실제 서버 authoritative 전투·피해·탈락 판정은 아직 별도 작업이다. 따라서 이 맵은 경쟁 가능한 공간과 위치 동기화를 제공하지만, 랭크 게임 수준의 치팅 방지와 hit validation을 보장하는 완전한 배틀로얄 서버는 아니다.
