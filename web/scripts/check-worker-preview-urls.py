"""Stop before deploying when the Worker's Version URLs (previews_enabled) are on or unknown.

Version URLs expose every uploaded version, including a 0% candidate, on its own public address that shares the
production bindings. `versions upload` does not change this setting, so the deploy reads it before uploading.
Auth comes from CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID and is never printed.
"""
import json
import os
import re
import sys
from urllib.error import HTTPError, URLError
from urllib.parse import quote
from urllib.request import Request, urlopen


def main():
    if len(sys.argv) != 2 or not re.fullmatch(r"[a-z0-9-]+", sys.argv[1]):
        sys.exit("사용법: check-worker-preview-urls.py <Worker 이름>")
    worker = sys.argv[1]
    token = os.environ.get("CLOUDFLARE_API_TOKEN", "")
    account = os.environ.get("CLOUDFLARE_ACCOUNT_ID", "")
    if not token or not re.fullmatch(r"[0-9a-f]{32}", account):
        sys.exit("FAIL Cloudflare 토큰과 계정 ID가 필요합니다")
    base = os.environ.get("CLOUDFLARE_API_BASE_URL", "https://api.cloudflare.com/client/v4").rstrip("/")
    url = f"{base}/accounts/{account}/workers/scripts/{quote(worker)}/subdomain"
    try:
        with urlopen(Request(url, headers={"Authorization": f"Bearer {token}"}), timeout=10) as response:
            payload = json.load(response)
    except HTTPError as error:
        sys.exit(f"FAIL Worker Version URL 설정을 읽지 못했습니다 (HTTP {error.code}). 확인 전에는 배포하지 않습니다.")
    except (URLError, TimeoutError, ValueError) as error:
        sys.exit(f"FAIL Worker Version URL 설정을 읽지 못했습니다 ({type(error).__name__}). 확인 전에는 배포하지 않습니다.")
    result = payload.get("result") if isinstance(payload, dict) and payload.get("success") is True else None
    enabled = result.get("previews_enabled") if isinstance(result, dict) else None
    if enabled is False:
        print(f"ok   {worker}: Version URL(previews_enabled) 꺼짐")
        return
    if enabled is True:
        sys.exit(
            f"FAIL {worker}: Version URL(previews_enabled)이 켜져 있습니다. 0% 후보가 운영 바인딩으로 공개 주소에 열리므로 "
            "배포하지 않습니다. 대시보드(Worker > Settings > Domains & Routes > Preview URLs)에서 끈 뒤 다시 실행하세요."
        )
    sys.exit(f"FAIL {worker}: 응답에서 previews_enabled를 확인하지 못했습니다. 확인 전에는 배포하지 않습니다.")


if __name__ == "__main__":
    main()
