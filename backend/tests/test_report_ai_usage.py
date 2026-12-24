import warnings

import httpx
import pytest

from scripts import report_ai_usage as cli


BASE = ["--base-url", "https://senpai.example.org"]
TOKEN = "fixture-admin-token"


@pytest.fixture
def transport(monkeypatch):
    create_client = httpx.Client
    monkeypatch.setenv("AI_REPORT_TOKEN", TOKEN)

    def configure(handler):
        def client(**options):
            assert options["follow_redirects"] is False
            assert options["trust_env"] is False
            return create_client(transport=httpx.MockTransport(handler), **options)

        monkeypatch.setattr(cli.httpx, "Client", client)

    return configure


def test_overview_prints_vietnamese_summary_and_passes_filters(transport, capsys):
    entry = {"calls": 2, "total_tokens": 30}
    data = {
        "start": "2026-12-01", "end": "2026-12-15", "error_rate": 0.25, "median_latency_ms": 25,
        "totals": {"calls": 4, "failures": 1, "timeouts": 1, "input_tokens": 30, "output_tokens": 10,
                   "total_tokens": 40, "estimates": 2},
        "by_feature": {"items": [{"feature": "chat", **entry}], "has_more": False},
        "by_model": {"items": [{"provider": "ollama", "model": "qwen2.5:3b", **entry}], "has_more": True},
        "top_users": {"items": [{"user_id": 7, **entry}], "has_more": False},
    }

    def handle(request):
        assert request.method == "GET"
        assert request.url.path == "/api/admin/ai/overview"
        assert request.headers["Authorization"] == f"Bearer {TOKEN}"
        assert dict(request.url.params) == {
            "start": "2026-12-01", "end": "2026-12-15", "feature": "chat",
            "provider": "ollama", "model": "qwen2.5:3b",
        }
        return httpx.Response(200, json=data)

    transport(handle)
    assert cli.main(BASE + ["--start", "2026-12-01", "--end", "2026-12-15", "--feature", "chat",
                            "--provider", "ollama", "--model", "qwen2.5:3b"]) == 0
    out = capsys.readouterr().out
    assert "Lượt gọi 4" in out and "Độ trễ trung vị 25 ms" in out
    assert "25.0%" in out and "ollama / qwen2.5:3b" in out and TOKEN not in out


def test_json_is_written_to_stdout_without_reformatting(transport, capsys):
    payload = b'{"totals":{"calls":0}}'
    transport(lambda _: httpx.Response(200, content=payload, headers={"Content-Type": "application/json"}))
    assert cli.main(BASE + ["--format", "json"]) == 0
    assert capsys.readouterr().out == payload.decode()


def test_csv_is_written_as_bytes_and_never_overwrites(transport, tmp_path, capsys):
    file = tmp_path / "report.csv"
    payload = b"day,user_id,actor\r\n2026-12-01,,system\r\n"
    requests = []

    def handle(request):
        requests.append(request)
        assert request.url.path == "/api/admin/ai/usage.csv"
        return httpx.Response(200, content=payload, headers={"Content-Type": "text/csv; charset=utf-8"})

    transport(handle)
    args = BASE + ["--format", "csv", "--output", str(file)]
    assert cli.main(args) == 0
    assert file.read_bytes() == payload
    assert cli.main(args) == 1
    assert file.read_bytes() == payload and len(requests) == 1
    assert "đã tồn tại" in capsys.readouterr().err


def test_stream_error_does_not_create_output_or_reveal_server_error(transport, tmp_path, capsys):
    class Interrupted(httpx.SyncByteStream):
        def __iter__(self):
            yield b"partial"
            raise httpx.ReadError(TOKEN)

    transport(lambda _: httpx.Response(200, stream=Interrupted(), headers={"Content-Type": "text/csv"}))
    file = tmp_path / "report.csv"
    assert cli.main(BASE + ["--format", "csv", "--output", str(file)]) == 1
    assert not file.exists()
    assert TOKEN not in capsys.readouterr().err


@pytest.mark.parametrize(("status", "message"), [
    (302, "chuyển hướng"), (401, "hết hạn"), (403, "tài khoản admin"),
    (422, "Bộ lọc"), (429, "giới hạn"), (500, "500"),
])
def test_errors_are_safe_and_redirect_is_not_followed(transport, capsys, status, message):
    requests = []

    def handle(request):
        requests.append(request)
        return httpx.Response(status, text=TOKEN, headers={"Location": "https://different.example.org"})

    transport(handle)
    assert cli.main(BASE) == 1
    out = capsys.readouterr()
    assert message in out.err and TOKEN not in out.err and out.out == ""
    assert len(requests) == 1


def test_cli_requires_https_for_remote_hosts_and_validates_dates(monkeypatch, capsys):
    monkeypatch.setattr(cli, "admin_token", lambda: pytest.fail("Invalid args must fail before reading credentials"))
    assert cli.main(["--base-url", "http://senpai.example.org"]) == 1
    assert "HTTPS" in capsys.readouterr().err
    with pytest.raises(SystemExit) as error:
        cli.main(BASE + ["--start", "2026-12-31", "--end", "2026-12-01"])
    assert error.value.code == 2
    assert cli.api_root("http://127.0.0.1:8000") == "http://127.0.0.1:8000/api/admin/ai"
    assert cli.api_root("https://example.org/senpai/") == "https://example.org/senpai/api/admin/ai"


def test_noninteractive_cli_requires_admin_token_env(monkeypatch, capsys):
    monkeypatch.delenv("AI_REPORT_TOKEN", raising=False)
    monkeypatch.setattr(cli.sys.stdin, "isatty", lambda: False)
    assert cli.main(BASE) == 1
    assert "AI_REPORT_TOKEN" in capsys.readouterr().err


def test_interactive_cli_refuses_to_echo_token(monkeypatch, capsys):
    monkeypatch.delenv("AI_REPORT_TOKEN", raising=False)
    monkeypatch.setattr(cli.sys.stdin, "isatty", lambda: True)
    monkeypatch.setattr(cli.sys.stderr, "isatty", lambda: True)

    def unavailable(_):
        warnings.warn("echo fallback", cli.GetPassWarning)
        pytest.fail("The prompt must stop before accepting echoed input")

    monkeypatch.setattr(cli, "getpass", unavailable)
    assert cli.main(BASE) == 1
    assert "chế độ ẩn" in capsys.readouterr().err
