"""Báo cáo sử dụng AI qua API chỉ đọc của SenpaiAI."""

import argparse
from datetime import date
from getpass import GetPassWarning, getpass
import ipaddress
import os
from pathlib import Path
import shutil
import sys
from tempfile import SpooledTemporaryFile
import warnings

import httpx


class ReportError(Exception):
    pass


def api_root(value):
    try:
        url = httpx.URL(value)
    except (httpx.InvalidURL, ValueError):
        raise ReportError("Địa chỉ máy chủ không hợp lệ.") from None
    if not url.host or url.userinfo or url.query or url.fragment or url.scheme not in {"http", "https"}:
        raise ReportError("Dùng địa chỉ gốc của máy chủ, không kèm thông tin đăng nhập, truy vấn hay fragment.")
    if url.scheme == "http":
        try:
            loopback = ipaddress.ip_address(url.host).is_loopback
        except ValueError:
            loopback = url.host == "localhost"
        if not loopback:
            raise ReportError("Máy chủ từ xa phải dùng HTTPS để bảo vệ token admin.")
    return str(url).rstrip("/") + "/api/admin/ai"


def admin_token():
    token = os.environ.get("AI_REPORT_TOKEN")
    if token is None:
        if not sys.stdin.isatty() or not sys.stderr.isatty():
            raise ReportError("Hãy cấp AI_REPORT_TOKEN từ kho bí mật khi chạy tự động.")
        try:
            with warnings.catch_warnings():
                warnings.simplefilter("error", GetPassWarning)
                token = getpass("Token truy cập admin (ẩn): ")
        except (EOFError, GetPassWarning):
            raise ReportError("Không thể nhập token ở chế độ ẩn. Hãy cấp AI_REPORT_TOKEN từ kho bí mật.") from None
    token = token.strip()
    if not token or any(not 33 <= ord(character) <= 126 for character in token):
        raise ReportError("Token truy cập admin trống hoặc không hợp lệ.")
    return token


def number(value):
    return f"{value:,}".replace(",", ".")


def text_report(data):
    totals = data["totals"]
    error_rate = data["error_rate"]
    median = data["median_latency_ms"]
    lines = [
        f"Sử dụng AI từ {data['start']} đến {data['end']}",
        f"Lượt gọi {number(totals['calls'])} · Lượt lỗi {number(totals['failures'])} · Quá thời gian {number(totals['timeouts'])}",
        f"Token đầu vào {number(totals['input_tokens'])} · Đầu ra {number(totals['output_tokens'])} · Tổng {number(totals['total_tokens'])}",
        f"Lượt có số liệu ước lượng {number(totals['estimates'])}",
        "Tỷ lệ lỗi " + (f"{error_rate:.1%}" if error_rate is not None else "chưa có dữ liệu"),
        "Độ trễ trung vị " + (f"{median:g} ms" if median is not None else "chưa có dữ liệu"),
    ]
    for title, key, fields in (
        ("Theo tính năng", "by_feature", ("feature",)),
        ("Theo nhà cung cấp và mô hình", "by_model", ("provider", "model")),
        ("Tài khoản dùng nhiều token nhất", "top_users", ("user_id",)),
    ):
        page = data[key]
        if page["items"]:
            lines.extend(("", title))
            for row in page["items"]:
                label = " / ".join(str(row[field]) for field in fields)
                lines.append(f"  {label} · {number(row['total_tokens'])} token · {number(row['calls'])} lượt")
            if page["has_more"]:
                lines.append("  Còn dữ liệu. Dùng bộ lọc hoặc báo cáo CSV để xem thêm.")
    return ("\n".join(lines) + "\n").encode("utf-8")


def check_response(response, expected_type):
    errors = {
        401: "Phiên đăng nhập đã hết hạn hoặc token không hợp lệ.",
        403: "Cần token của tài khoản admin đang hoạt động.",
        404: "Không tìm thấy API báo cáo trên máy chủ đã chọn.",
        422: "Bộ lọc không hợp lệ. Khoảng ngày có tối đa 366 ngày và không thể kết thúc trong tương lai.",
        429: "Đã đạt giới hạn đọc báo cáo. Hãy đợi rồi thử lại.",
    }
    if response.status_code in errors:
        raise ReportError(errors[response.status_code])
    if response.is_redirect:
        raise ReportError("Máy chủ yêu cầu chuyển hướng. Hãy dùng địa chỉ gốc của API.")
    if response.status_code != 200:
        raise ReportError(f"API báo cáo trả mã HTTP {response.status_code}.")
    media_type = response.headers.get("Content-Type", "").split(";", 1)[0].strip().lower()
    if media_type != expected_type:
        raise ReportError("API trả về định dạng báo cáo không mong đợi.")


def fetch_report(client, root, output_format, params, destination):
    is_csv = output_format == "csv"
    endpoint = "usage.csv" if is_csv else "overview"
    media_type = "text/csv" if is_csv else "application/json"
    with client.stream("GET", f"{root}/{endpoint}", params=params, headers={"Accept": media_type}) as response:
        check_response(response, media_type)
        if output_format == "text":
            try:
                response.read()
                report = text_report(response.json())
            except (KeyError, TypeError, ValueError):
                raise ReportError("API trả về báo cáo tổng quan không hợp lệ.") from None
            destination.write(report)
        else:
            for chunk in response.iter_bytes():
                destination.write(chunk)


def parse_date(value):
    try:
        day = date.fromisoformat(value)
    except ValueError:
        raise argparse.ArgumentTypeError("Dùng ngày theo định dạng YYYY-MM-DD.") from None
    if value != day.isoformat():
        raise argparse.ArgumentTypeError("Dùng ngày theo định dạng YYYY-MM-DD.")
    return day


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--base-url", required=True, help="Địa chỉ gốc, ví dụ https://senpai.example.org")
    parser.add_argument("--start", type=parse_date, help="Ngày đầu tiên, tính cả ngày này (YYYY-MM-DD)")
    parser.add_argument("--end", type=parse_date, help="Ngày cuối cùng, tính cả ngày này (YYYY-MM-DD)")
    parser.add_argument("--feature", help="Lọc theo tên tính năng")
    parser.add_argument("--provider", help="Lọc theo tên nhà cung cấp")
    parser.add_argument("--model", help="Lọc theo tên mô hình")
    parser.add_argument("--format", choices=("text", "json", "csv"), default="text", help="Định dạng đầu ra, mặc định text")
    parser.add_argument("--output", type=Path, help="Ghi vào tệp mới, mặc định ghi ra stdout")
    args = parser.parse_args(argv)
    if args.start and args.end and not 0 <= (args.end - args.start).days < 366:
        parser.error("Khoảng ngày phải theo thứ tự và dài tối đa 366 ngày.")

    params = {key: str(getattr(args, key)) for key in ("start", "end", "feature", "provider", "model")
              if getattr(args, key) is not None}
    try:
        root = api_root(args.base_url)
        if args.output and args.output.exists():
            raise ReportError("Tệp đầu ra đã tồn tại. Hãy chọn tên tệp mới.")
        token = admin_token()
        with httpx.Client(headers={"Authorization": f"Bearer {token}"}, follow_redirects=False,
                          trust_env=False, timeout=httpx.Timeout(60, connect=5)) as client:
            with SpooledTemporaryFile(max_size=1024 * 1024) as report:
                fetch_report(client, root, args.format, params, report)
                report.seek(0)
                if args.output is None:
                    shutil.copyfileobj(report, sys.stdout.buffer)
                else:
                    with open(args.output, "xb", opener=lambda path, flags: os.open(path, flags, 0o600)) as destination:
                        shutil.copyfileobj(report, destination)
    except (ReportError, httpx.HTTPError, OSError) as error:
        if isinstance(error, ReportError):
            detail = str(error)
        elif isinstance(error, httpx.TimeoutException):
            detail = "Máy chủ phản hồi quá thời gian."
        elif isinstance(error, httpx.HTTPError):
            detail = "Không tải được báo cáo. Hãy kiểm tra địa chỉ, kết nối và chứng chỉ máy chủ."
        else:
            detail = "Không đọc hoặc ghi được báo cáo. Hãy kiểm tra quyền và đường dẫn đầu ra."
        print(detail, file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    sys.stderr.reconfigure(encoding="utf-8")
    raise SystemExit(main())
