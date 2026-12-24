# Amy's Hobby Archive

에이미의 취미생활 포트폴리오 아카이브 페이지입니다.

- **디자인**: `#FFDADA` 파스텔 핑크 포인트 + 심플 미니멀 카드 레이아웃
- **카테고리**: `전체 / 웹앱 / 웹페이지 / 게임 / 기타`
- **보안 방식**: 정적 클라이언트 측 암호화 (`PBKDF2-SHA256` 200,000 iterations + `AES-256-GCM`)
  - 공개 작품(`🌐 공개`)은 바로 열립니다.
  - 보안 작품(`🔒 보안`)의 URL·로컬 경로·메모는 암호화되어 `data/projects.json`에 저장되며, 비밀번호를 입력해야 브라우저 메모리에서 복호화됩니다.
  - 원본 목록(`projects.source.json`)과 비밀번호 환경변수(`.env`)는 `.gitignore`로 제외됩니다.

## 프로젝트 추가 · 수정 · 삭제

로컬 환경에 `.env`(`ARCHIVE_PASSCODE=...`)와 `projects.source.json`이 준비된 상태에서 아래 스크립트를 사용합니다.

```bash
# 보안 프로젝트 추가 및 자동 배포 (기본값: 보안)
node scripts/add-project.mjs \
  --id my-project \
  --title "새 프로젝트" \
  --category "웹앱" \
  --summary "한 줄 설명" \
  --url "https://example.com" \
  --tags "태그1,태그2" \
  --publish

# 공개 프로젝트로 등록할 경우 --public 추가
node scripts/add-project.mjs \
  --id my-public-page \
  --title "공개 웹페이지" \
  --category "웹페이지" \
  --url "https://example.com" \
  --public \
  --publish

# 프로젝트 삭제
node scripts/add-project.mjs --remove my-project --publish
```

## 데이터 재빌드 및 검증

```bash
node scripts/build-data.mjs
node scripts/verify.mjs
```
