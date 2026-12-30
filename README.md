# Perabel Game Core

게임 서버의 NATS 연결, 상태 확인, 정상 종료, v1 요청 검증과 대국 시작 절차를 관리한다. 서버마다 게임 엔진과 명령 등록만 구현한다. 중앙 서버가 사용하는 v1 형식과 대기 상태 표기 `watting`을 유지한다.

## 개발

Node.js 22.16 이상에서 `npm ci` 후 `npm test`를 실행한다. 게임 규칙은 각 서버에 두고 공통 이벤트 처리만 이곳에서 수정한다.

- `src/protocol.ts`는 방 공통 필드, 요청과 응답, NATS 주제를 정의한다.
- `src/executor.ts`는 요청을 검증하고 복제한 방에만 명령을 적용한다. 관전자의 실제 착수 권한은 각 엔진에서 검사한다.
- `src/table.ts`는 세 명 이상, 비공개 패, 동시 선택이 있는 게임의 공통 틀이다. 게임은 `setup`, `act`, `auto`(시간 초과나 퇴장 시 둘 합법적인 수), `resume`만 구현한다. `view`는 모두에게, `hands[자리]`는 그 자리 사람에게만 보내고 `secret`은 누구에게도 보내지 않으므로 중앙 서버는 게임 규칙을 몰라도 비밀을 지킬 수 있다. 자리는 `players`의 순서로 표현한다.
- `src/runtime.ts`는 서버 연결과 재연결, 헬스 체크, 종료를 관리한다.

## 서버에 적용

게임 서버는 GitHub의 비공개 `Perabel-hub/game-core` 저장소에서 npm Git 의존성을 직접 설치한다. 각 서버의 package.json 및 package-lock.json은 동일한 전체 커밋 SHA를 고정한다. `prepare` 스크립트에서 TypeScript를 빌드하므로 별도 dist 커밋이나 로컬 압축 파일이 필요하지 않다.

1. GitHub에 접근 가능한 로컬 Git 인증(읽기 권한)을 준비한다.
2. game-core 테스트를 통과한 커밋을 master에 먼저 push한다.
3. 필요하면 동일 상위 폴더에서 `npm run sync -- chess` 또는 `npm run sync`로 게임 서버의 Git 의존성을 갱신한다.
4. 게임 서버에서 `npm ci`, `npm test`, `npm run test:nats`를 실행하고 게임 저장소를 커밋한다.

CI는 `GAME_CORE_READ_TOKEN`을 사용하며, 운영 Docker 빌드 인증 설정은 backend의 GAME_CORE.md를 참고한다. 토큰을 Git URL이나 package.json/lockfile에 포함하지 않는다. 롤백은 해당 게임 서버의 이전 커밋 SHA와 잠금 파일을 함께 복원하여 수행한다.
