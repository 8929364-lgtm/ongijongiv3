# 옹기종기 (Ongijongi) - 배포 및 연동 가이드

## 1. 파일 구성
- `index.html` : 메인 HTML 파일 (Supabase JS v2, QRCode CDN 포함)
- `style.css` : 크림색/피치/블루 파스텔 톤 반응형 스타일
- `app.js` : 일정 조율, 추천 일정, 공지 체크리스트, 차수별 최소 송금 정산, Supabase 실시간 연동
- `config.js` : Supabase URL / ANON KEY 설정 파일 (비워두면 로컬 체험 모드로 동작)
- `config.example.js` : 설정 예시 파일
- `supabase_schema.sql` : Supabase DB 테이블 및 RLS 보안 정책 SQL
- `.env.example` : 환경변수 예시 파일
- `assets/` : 로고(`logo-symbol.png`) 및 캐릭터 이미지(`chick.webp`, `bear.webp`, `rabbit.webp`, `dog.webp`, `cat.webp`)를 넣는 폴더

## 2. Supabase 설정 방법
1. [Supabase](https://supabase.com)에서 새 프로젝트 생성 (무료 플랜 가능)
2. **Authentication > Providers > Anonymous Sign-Ins** 활성화
3. **SQL Editor**에서 `supabase_schema.sql` 내용 붙여넣고 **Run**
4. **Project Settings > API**에서 `Project URL`과 `anon public key` 복사
5. `config.js`에 붙여넣기

## 3. GitHub + Netlify 배포
1. 이 폴더 전체를 GitHub 저장소에 업로드
2. Netlify에서 **Add new site > Import an existing project**로 GitHub 저장소 연결
3. Build command 없음, Publish directory `/` 로 설정 후 **Deploy**
4. 발급된 `https://...netlify.app` 링크를 디스코드나 카카오톡에 공유!
