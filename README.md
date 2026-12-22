# Perabel Game Core

게임 서버의 NATS 연결, 상태 확인, 정상 종료, v1 요청 검증과 대국 시작 절차를 관리한다. 서버마다 게임 엔진과 명령 등록만 구현한다. 중앙 서버가 사용하는 v1 형식과 대기 상태 표기 `watting`을 유지한다.

## 개발

Node.js 22.16 이상에서 `npm ci` 후 `npm test`를 실행한다. 게임 규칙은 각 서버에 두고 공통 이벤트 처리만 이곳에서 수정한다.

- `src/protocol.ts`는 방 공통 필드, 요청과 응답, NATS 주제를 정의한다.
- `src/executor.ts`는 요청을 검증하고 복제한 방에만 명령을 적용한다. 관전자의 실제 착수 권한은 각 엔진에서 검사한다.
- `src/runtime.ts`는 서버 연결과 재연결, 헬스 체크, 종료를 관리한다.

## 서버에 적용

독립적인 Docker 빌드를 위해 비공개 패키지를 npm tarball로 배포한다. 패키지 압축 파일과 무결성 값이 기록된 잠금 파일을 함께 커밋한다. 게임 서버에서 별도의 레지스트리 토큰이나 game-core 체크아웃이 필요하지 않다.

1. 변경 후 `npm version patch --no-git-tag-version`으로 새 버전을 만든다. 호환성이 달라지면 적절한 버전을 선택한다.
2. 같은 상위 폴더에 있는 체스 서버에 먼저 `npm run sync -- chess`로 배포 파일을 갱신한다.
3. 체스 저장소에서 `npm ci`, `npm test`, 테스트용 NATS를 연결한 `npm run test:nats`를 실행한다.
4. `npm run sync`로 6개 서버를 갱신하거나 `npm run sync -- go poker`처럼 대상만 지정한다. 각 저장소에서 설치와 테스트를 반복하고 커밋한다.

sync는 패키지와 의존성 명세만 갱신한다. 실행 중인 서버를 재시작하지 않는다. 롤백할 때는 해당 서버의 vendor와 package.json, package-lock.json 및 어댑터를 함께 이전 커밋으로 되돌린다.
