# FieldPlay

여러 현미경 시야를 같은 촬영 회차에 맞춰 재생하고, 형광 채널과 DIC 영상을 비교하는 한국어 뷰어입니다.

**[웹앱 열기](https://knu19css.github.io/fieldplay/)** · [macOS 앱 다운로드](https://github.com/knu19css/fieldplay/releases/latest/download/FieldPlay-macOS.zip) · [오프라인 웹앱 다운로드](https://github.com/knu19css/fieldplay/releases/latest/download/FieldPlay-Web.zip)

![합성 예제 20개 시야를 동시에 재생하는 FieldPlay 화면](preview.png)

## 시작하기

1. 웹앱을 열거나 macOS용 ZIP을 풀고 `FieldPlay.app`을 실행합니다. 처음에는 합성 예제가 표시됩니다.
2. **폴더 열기**를 누르고 `playback.html`과 두 하위 폴더가 함께 있는 상위 폴더를 선택합니다. 브라우저에서 폴더 접근을 요청할 수 있습니다.
3. **재생**을 누릅니다. 시야를 클릭하면 전체 해상도로 확대됩니다. DIC가 있는 시야에서는 DIC 합성 영상과 형광 영상을 나란히 볼 수 있습니다.
4. 히스토그램의 두 손잡이를 움직여 채널별 하한과 상한을 조절합니다. **저장**과 **불러오기**로 JSON 설정을 옮길 수 있습니다.

웹앱은 브라우저에서 폴더를 읽으며 선택한 파일을 서버에 전송하지 않습니다. 앱 화면과 합성 예제만 오프라인 캐시에 저장합니다. 다시 방문하면 로컬 폴더를 다시 선택하세요. 인터넷 없이 처음 실행하려면 오프라인 웹앱 ZIP을 풀고 `index.html`을 엽니다.

macOS 앱은 macOS 14 이상용 Universal 바이너리입니다. Apple Silicon과 Intel 빌드를 포함합니다. 마지막으로 열었던 폴더의 경로를 이 Mac에 기억합니다. 배포판은 임시 서명(ad hoc) 상태로 Apple 공증을 받지 않아 다운로드한 앱은 macOS에서 실행을 차단할 수 있습니다. 아래 명령으로 소스에서 직접 빌드할 수도 있습니다.

## 재생 폴더 형식

`playback.html`용으로 미리 변환된 폴더를 지원합니다. 일반 TIFF나 MP4만 들어 있는 폴더는 지원하지 않습니다.

```text
재생 폴더/
├── first_frames/
│   ├── metadata.js
│   ├── F01.js
│   └── …
├── time_frames/
│   ├── timeline.js
│   ├── T01.js
│   ├── T02.js
│   ├── T02_F01.js
│   └── …
├── videos/               선택 사항
├── review/               선택 사항
└── data/dic_inventory.csv
```

채널 파일의 JavaScript 래퍼는 문자열로 읽습니다. 메타데이터와 압축된 채널 데이터를 추출하며 원본 스크립트는 실행하지 않습니다. 자료와 측정값은 저장소 및 배포 파일에 포함하지 않습니다. 예제는 앱에서 계산한 가상 데이터입니다.

- 격자에서는 각 시점의 미리보기를 합성하고, 확대하면 선택한 시야의 원본 채널에서 합성합니다.
- 시간 표시는 각 시야의 첫 촬영을 기준으로 합니다. 격자에서는 첫 번째 시야의 경과 시간을 표시합니다.
- Green, Red, Hoechst 히스토그램은 원본 픽셀 기준입니다. 격자에서는 모든 시야를 합산하고 확대하면 선택한 시야만 집계합니다. 표시 범위를 바꿔도 분포는 유지됩니다.
- 채널 표시, DIC 표시, 비교 기준과 밝기 범위를 JSON으로 복원합니다. 현재 프레임 번호는 기록용입니다.
- 부속 파일이 있으면 **영상 목록**에서 DIC 합본과 개별 MP4 등을 열 수 있습니다.

| 키 | 동작 |
| --- | --- |
| K | 재생과 일시정지 |
| , / . | 이전 프레임과 다음 프레임 |
| Space | 누르는 동안 비교 기준 표시 |
| ← / → | 확대 화면에서 이전 시야와 다음 시야 |
| Esc | 대화상자 닫기 또는 전체 시야 보기 |
| ⌘O / ⌘S | macOS에서 폴더 열기와 설정 저장 |

## 빌드와 검증

`docs/`는 GitHub Pages에 게시하는 정적 웹앱입니다. macOS 앱도 이 디렉터리의 뷰어를 번들에 포함합니다. 웹 파일을 교체할 때 `docs/sw.js`의 캐시 버전을 함께 갱신합니다.

macOS와 Xcode Command Line Tools가 설치된 환경에서 실행합니다.

```sh
./scripts/build-mac.sh
dist/FieldPlay.app/Contents/MacOS/FieldPlay --smoke-test
```

출력은 `dist/FieldPlay.app`과 `dist/FieldPlay-macOS.zip`입니다. 첫 실행 시 특정 폴더를 연결하려면 앱 옆에 `FieldPlay.local.json`을 두고 `{"folder":"/absolute/path/to/playback"}` 형태로 지정합니다. 이 설정은 Git과 배포 ZIP에서 제외합니다.

Node.js 22 이상에서 아래 명령으로 데이터 형식과 합성을 확인합니다. 경로를 지정하면 원본 메타데이터의 SHA-256과 격자, 채널, 합성 RGB를 대조하고 채널별 히스토그램을 다시 셉니다.

```sh
node tests/data.cjs
node tests/data.cjs "/path/to/playback-folder"
```

브라우저 테스트에는 로컬 Playwright와 Google Chrome이 필요합니다. 폴더 인자를 생략하면 합성 예제로 실행합니다.

```sh
node tests/browser.cjs
node tests/browser.cjs "/path/to/playback-folder"
```
