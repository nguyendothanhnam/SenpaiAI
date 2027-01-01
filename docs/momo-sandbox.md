# Kiểm thử thanh toán gói AI với MoMo

**Dành cho người thử trên web, Expo và quản trị viên.** Mục tiêu là mua một gói bằng số dư thử, chứng minh máy chủ cấp đúng quyền một lần, rồi hoàn tiền và đối soát được. Tất cả các bước trong tài liệu này dùng môi trường riêng và dữ liệu giả.

| Bạn đang có gì? | Bắt đầu ở đâu? | Có thể kết luận gì? |
|---|---|---|
| Chưa có tài khoản doanh nghiệp MoMo | [Chạy ngoại tuyến](#ngoai-tuyen) | Kiểm tra nghiệp vụ bằng trình giả lập và phản hồi HTTP dựng trong kiểm thử. |
| Có thông tin tích hợp thử và ví MoMo Test | [Nối Sandbox](#sandbox) | Kiểm tra tạo phiên, thanh toán, IPN từ MoMo và kết quả trên máy chủ. |
| Chuẩn bị thu tiền | [Checklist vận hành riêng](momo-live-checklist.md) | Cần nghiệm thu và phê duyệt riêng trước khi mở bán. |

**Phiên bản tham chiếu:** MoMo Developers v3, API cổng v2, thanh toán ví một bước `captureWallet`, VND nguyên đồng. Xem [nguồn và thứ tự ký ở Phần A](momo-adapter.md). Các ca kiểm thử tự động trong kho dùng dữ liệu mô phỏng. Chưa có bằng chứng giao dịch từ tài khoản MoMo Sandbox của dự án.

> **Điểm dừng khi tạo phiên.** [Bảng phản hồi tạo phiên của MoMo](https://developers.momo.vn/v3/docs/payment/api/wallet/onetime/) và ví dụ JSON khác nhau ở trường chữ ký. Nếu có trường `signature` trong phản hồi tạo phiên, bộ điều hợp dừng xử lý. Ghi thời điểm, môi trường, mã đơn và mã lỗi, hỏi MoMo về công thức cùng mẫu kiểm chứng cho đúng sản phẩm. Giữ nguyên kiểm tra chữ ký IPN. Tuyệt đối không tự đổi chuỗi ký hoặc bỏ kiểm tra để chạy tiếp.

<a id="ngoai-tuyen"></a>
## 1. Chạy ngay khi chưa có tài khoản MoMo

**Chọn cách thử:** nếu chỉ muốn bấm thử thành công, lỗi và hủy, bắt đầu với giả lập ở dưới. Nếu đang kiểm tra thay đổi mã, chạy bộ lệnh tự động trước. Cả hai cách đều hoạt động khi chưa có bộ khóa MoMo.

### Kiểm thử tự động

Mở PowerShell ở thư mục gốc của dự án, dùng môi trường Python và các gói đã cài. Ví dụ dùng thư mục `backend/venv`. Nếu môi trường cục bộ tên khác, đổi đường dẫn tới Python tương ứng.

~~~powershell
Push-Location backend
.\venv\Scripts\python.exe -m pytest -q -p no:cacheprovider tests/test_momo_gateway.py tests/test_ai_billing.py tests/test_payment_api.py
Pop-Location
Push-Location frontend
node --test tests/payments.test.mjs
Pop-Location
Push-Location mobile
.\node_modules\.bin\tsx.cmd --test tests/payments.test.ts
Pop-Location
~~~

Bộ kiểm thử backend tạo DB SQLite cô lập, giả lập HTTP tới MoMo và tự ký thông báo bằng khóa kiểm thử. Kết quả cần đạt là không có ca lỗi. Khi chạy một ca để điều tra, dùng `-k` với tên ca từ [tệp kiểm thử MoMo](../backend/tests/test_momo_gateway.py). Nếu cần xem lỗi, dùng `--tb=short` và kiểm tra nội dung trước khi chia sẻ.

### Thử bằng tay với cổng giả lập

1. Chuẩn bị **một DB phát triển riêng**, tài khoản học viên thử và tài khoản admin khác nhau. Khởi động từ [hướng dẫn dự án](../README.md). Đảm bảo API và Alembic cùng dùng DB này. Kiểm tra bản sao lưu và kết nối trước khi nâng cấp. Tại `backend`, dùng `.\venv\Scripts\python.exe -m alembic current` và `.\venv\Scripts\python.exe -m alembic heads`. Nhánh tích hợp dùng revision `0057` sau `0056`. Chỉ trên DB thử đã được phép, nâng bằng `.\venv\Scripts\python.exe -m alembic upgrade 0059` sau khi xác nhận revision 0058. Khi lệch nhánh, dừng để kiểm tra lịch sử. Giữ dữ liệu đối soát, tránh `stamp` và hạ revision.
2. Trong cửa sổ chạy FastAPI, đặt các biến dưới đây. Với nhiều tiến trình hoặc cần thử qua lần khởi động lại, cấp cùng `PAYMENT_MOCK_SECRET` tạm từ kho bí mật cho chúng. Thiếu biến này, khóa giả lập chỉ tồn tại trong tiến trình.
3. Mở web bằng `npm.cmd run dev` trong `frontend`. Đặt `VITE_API_BASE_URL=http://127.0.0.1:8000/api` cho phiên chạy cục bộ nếu cần. Đăng nhập bằng tài khoản học viên, kiểm tra nhãn **Giả lập**. Trong **Quản trị AI → Gói AI**, kiểm tra có phiên bản đang bán với giá lớn hơn 0. Nếu cần, tạo gói thử riêng theo quy trình xác nhận và ghi lý do của trang quản trị. Gói giá 0 kích hoạt trực tiếp, bỏ qua cổng.
4. Vào **So sánh gói**, chọn gói có phí, kiểm tra số tiền, thời hạn, thời điểm bắt đầu và xác nhận. Trang giả lập cung cấp các lựa chọn thành công, thất bại, hủy, hết hạn, gửi lặp và đến chậm. Dùng đơn mới cho từng kết quả cuối. Mở lịch sử và Tổng quan gói để kiểm tra. Hoàn thành các đơn còn chờ trước khi chuyển cổng.

~~~powershell
# Trong backend, sau khi đã chọn DB phát triển riêng
$env:APP_ENVIRONMENT = 'development'
$env:PAYMENT_PROVIDER = 'mock'
$env:PAYMENT_MODE = 'mock'
$env:PAYMENT_SANDBOX = 'true'
$env:PAYMENT_LIVE_ENABLED = 'false'
.\venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --no-access-log
~~~

> Mua thử vẫn thay đổi quyền gói thật trong DB được chọn. Cách ly cả DB, tài khoản, thông báo và tác vụ nền khỏi sản xuất. Đóng web, Expo và các tiến trình cũ khi đổi môi trường. Một đơn đang chờ giữ cổng ban đầu.

<a id="sandbox"></a>
## 2. Đăng ký môi trường thử và chuẩn bị ví

[Hồ sơ doanh nghiệp MoMo bằng tiếng Việt](https://developers.momo.vn/v3/vi/docs/payment/onboarding/merchant-profile/) và [hướng dẫn tích hợp](https://developers.momo.vn/v3/vi/docs/payment/onboarding/integration-process/) là nguồn cho thủ tục đăng ký, thông tin truy cập và cách nộp kết quả kiểm thử.

**Phân biệt ba tài khoản:** tài khoản MoMo dành cho doanh nghiệp quản lý thông tin tích hợp, ví Test đóng vai người trả, tài khoản học viên trong ứng dụng nhận gói. Admin dự án kiểm tra và hoàn tiền bằng phiên quản trị riêng.

1. Người có quyền đại diện vào [MoMo dành cho doanh nghiệp](https://business.momo.vn/), chọn đăng ký, cung cấp thông tin tài khoản, thông tin kinh doanh, giấy tờ theo yêu cầu và chọn giải pháp nhận thanh toán trực tuyến bằng ví. Kiểm tra quyền truy cập môi trường **Test** sau đăng ký. [Hồ sơ nhà bán](https://developers.momo.vn/v3/docs/payment/onboarding/merchant-profile/) · [Quy trình tích hợp](https://developers.momo.vn/v3/vi/docs/payment/onboarding/integration-process/)
2. Trong phần tích hợp của tài khoản thử, lấy **Partner Code**, **Access Key**, **Secret Key** cùng một đối tác, cùng môi trường. Nếu chưa thấy bộ thông tin này, kiểm tra quyền tích hợp với MoMo. Chỉ cấp cho backend. Không chia sẻ khóa qua trò chuyện, Git, ảnh màn hình, Postman đồng bộ đám mây, biến `VITE_*` hay `EXPO_PUBLIC_*`.
3. Dùng thiết bị thử riêng. Tải **MoMo Test** từ liên kết trong [Hướng dẫn test chính thức](https://developers.momo.vn/v3/vi/docs/payment/onboarding/test-instructions/). MoMo hướng dẫn gỡ app thường trước khi cài bản test. Chọn máy riêng để tránh ảnh hưởng ví cá nhân. Tạo ví với số 10 chữ số dành cho QA, dùng OTP **chỉ trong ứng dụng thử**, đặt mật khẩu sáu chữ số và hoàn tất hồ sơ thử. Nếu có yêu cầu eKYC, liên hệ MoMo.
4. Trong ví thử chọn **Ví của tôi → Liên kết tài khoản** hoặc **Nạp tiền**, chọn ngân hàng theo hướng dẫn và liên kết bằng số thẻ ATM thử. Nạp lượng tiền giả đủ cho gói đã chọn. Có thể gặp hạn chế trong 24 giờ đầu. Dùng ví thứ hai có số dư thấp để thử từ chối giao dịch.

| Dữ liệu thử công khai | Dùng ở đâu |
|---|---|
| OTP mặc định trong hướng dẫn tạo ví là `0000` hoặc `000000` tùy màn hình | Chỉ trong MoMo Test. Mật khẩu của ví mới do người thử đặt. |
| Agribank thử, số thẻ dạng `9704 05XX XXXX XXXX`, mỗi X là một chữ số | Chỉ để liên kết và nạp số dư ví Test. Nhập tên và ngày phát hành theo màn hình thử và hướng dẫn hiện hành. |

[Nguồn dữ liệu ví và thẻ thử](https://developers.momo.vn/v3/vi/docs/payment/onboarding/test-instructions/). Luồng này dùng ví. Danh sách thẻ thanh toán ATM trực tiếp, thẻ quốc tế và trả sau thuộc các phương thức khác. Ứng dụng không có ô nhập số thẻ, OTP hay PIN. Nếu MoMo thay đổi mẫu, dừng ca liên quan và lấy dữ liệu mới từ trang chính thức.

## 3. Cho MoMo gọi được máy phát triển

**Thứ tự chạy:** giữ backend giả lập để kiểm tra mạng → bật proxy và đường hầm → sao chép địa chỉ → chuyển backend sang cấu hình thử ở mục 4 → kiểm lại bằng các lệnh bên dưới. Lần kiểm IPN khi backend còn ở chế độ giả lập sẽ nhận 503.

Máy chủ MoMo cần gọi **POST** đến IPN qua HTTPS công khai. Trình duyệt cần **GET** đến trang quay lại. Chỉ công khai hai tuyến này. Web và ứng dụng vẫn gọi API riêng có đăng nhập.

**Cách dùng tạm thời trên Windows:** dùng [Caddy](https://caddyserver.com/docs/install) làm bộ lọc cục bộ trước [Cloudflare Quick Tunnel](https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/). Hai công cụ chạy ngoài ứng dụng. Nếu đã có máy thử với miền HTTPS ổn định, có thể cấu hình quy tắc đường dẫn tương đương tại proxy đó. Dùng miền ổn định khi MoMo yêu cầu đăng ký trước tên miền.

1. Giữ API tại `127.0.0.1:8000`, tắt ghi truy cập và gỡ lỗi. Tạo tệp văn bản tạm `Caddyfile.momo` ngoài kho mã với nội dung dưới đây. Cổng 8787 chỉ lắng nghe máy cục bộ. [Cách khớp đường dẫn và phương thức trong Caddy](https://caddyserver.com/docs/caddyfile/matchers) · [Chuyển tiếp HTTP](https://caddyserver.com/docs/caddyfile/directives/reverse_proxy)

~~~caddyfile
{
    admin off
}

http://:8787 {
    bind 127.0.0.1
    @ipn {
        method POST
        path /api/payments/momo/ipn
    }
    @back {
        method GET
        path /api/payments/momo/return
    }
    handle @ipn {
        reverse_proxy 127.0.0.1:8000 {
            header_up Host localhost
        }
    }
    handle @back {
        reverse_proxy 127.0.0.1:8000 {
            header_up Host localhost
        }
    }
    handle {
        respond 404
    }
}
~~~

2. Dùng hai cửa sổ độc lập. Trong cửa sổ đầu tại thư mục chứa tệp, chạy `caddy validate --config .\Caddyfile.momo --adapter caddyfile`, rồi `caddy run --config .\Caddyfile.momo --adapter caddyfile`. Trong cửa sổ thứ hai chạy lệnh dưới đây sau khi cài [cloudflared từ Cloudflare](https://developers.cloudflare.com/tunnel/downloads/).

~~~powershell
cloudflared tunnel --url http://127.0.0.1:8787
~~~

3. Lấy địa chỉ HTTPS tạm `https://…trycloudflare.com` từ màn hình. Cấu hình hai URL ở mục 4 bằng **cùng địa chỉ này**. Luôn giữ nguyên phần `/api`. Không nối dấu gạch cuối, cổng tùy ý, truy vấn hay fragment. Proxy đặt Host nội bộ là `localhost`, vì vậy FastAPI cần cho phép `localhost`. Không mở toàn bộ `ALLOWED_HOSTS` hoặc CORS cho callback.
4. Chạy các phép thử sau từ máy khác nếu có thể. Chỉ dùng dữ liệu rỗng. Xác nhận Caddy từ chối yêu cầu vào tài liệu API và API admin. Không cấu hình trang đăng nhập, chuyển hướng, câu đố chống bot hoặc bộ nhớ đệm trước IPN.

~~~powershell
$base = 'https://TEN-TAM.trycloudflare.com' # thay bằng địa chỉ đường hầm
curl.exe -s -o NUL -w '%{http_code}' "$base/docs"                              # 404
curl.exe -s -o NUL -w '%{http_code}' "$base/api/admin/ai/payments/monitor"     # 404
curl.exe -s -o NUL -w '%{http_code}' "$base/api/payments/momo/return"          # 200
curl.exe -s -o NUL -w '%{http_code}' -H 'Content-Type: application/json' --data '{}' "$base/api/payments/momo/ipn"
# 400 sau khi cấu hình sandbox hợp lệ, vì thiếu chữ ký. Không có quyền nào được cấp.
~~~

**Bảo vệ dữ liệu:** đường hầm công khai qua bên thứ ba. Chỉ dùng DB và ví thử. Không trỏ đường hầm thẳng vào cổng 8000, máy chủ Vite, Metro, Postgres hay giao diện quản trị. Không bật ghi nội dung/chữ ký, URL đầy đủ, tiêu đề xác thực hoặc tính năng xem lại yêu cầu. Mã hóa HTTPS vẫn cần kiểm chữ ký. Không gửi IPN tự chế vào máy chủ đang có giao dịch.

**Địa chỉ nguồn:** `MOMO_IPN_IPS` nhận danh sách IP đơn phân tách bằng dấu phẩy. Backend kiểm tra IP kết nối mà nó nhận được. Với ví dụ trên, FastAPI chỉ thấy proxy cục bộ khi chạy `--no-proxy-headers`. Để trống biến này trong môi trường thử cô lập, kiểm tra HMAC luôn bật. Nếu đối tác yêu cầu lọc IP, dùng điểm vào có thể xác thực IP nguồn rồi giới hạn ngay tại đó. Lấy đúng cột **Outcoming** cho từng môi trường trong [bảng IP MoMo](https://developers.momo.vn/v3/vi/docs/payment/onboarding/integration-process/), xác nhận lại với MoMo. Đừng lấy IP máy chủ đích, tin tùy ý `X-Forwarded-For` hay cho phép toàn bộ IP Internet.

## 4. Cấu hình backend dùng cổng thử

| Khi điền cấu hình | Giá trị và kiểm tra |
|---|---|
| Mã đối tác | Chép Partner Code của hồ sơ **Test**. Kiểm tra trùng khớp với hai khóa do cùng hồ sơ cấp. |
| Trang quay lại | Dùng URL HTTPS công khai có đuôi `/api/payments/momo/return`. Khi người dùng quay lại, trang cung cấp đường dẫn tra cứu. |
| Thông báo | Dùng URL HTTPS công khai có đuôi `/api/payments/momo/ipn`. Đường gọi đi của máy chủ tới MoMo và đường gọi về máy này đều phải hoạt động. |
| Thời hạn và hạn mức | Các số tiền dưới đây tính theo VND nguyên đồng. Gói thử có giá từ 1.000 ₫ đến giá trị nhỏ hơn giữa hạn mức cấu hình và 50.000.000 ₫ theo [đặc tả ví](https://developers.momo.vn/v3/docs/payment/api/wallet/onetime/). |
| Nguồn cấu hình | [Mẫu biến máy chủ](../backend/env.example) · [Cách đọc biến môi trường](../backend/app/core/config.py) · [Các điều kiện cho phép tạo phiên](../backend/app/services/momo_gateway.py). |

Đặt biến cho **tiến trình FastAPI** trong cửa sổ PowerShell từ thư mục `backend`, sau khi dừng tiến trình giả lập. Giữ nguyên cấu hình xác thực và DB thử đã kiểm tra. Cấu hình dưới đây chỉ điền thông tin công khai.

~~~powershell
$base = 'https://TEN-TAM.trycloudflare.com'  # thay tên miền thực tế, không có dấu / cuối
$env:APP_ENVIRONMENT = 'development'
$env:PAYMENT_PROVIDER = 'momo'
$env:PAYMENT_MODE = 'sandbox'
$env:PAYMENT_SANDBOX = 'true'
$env:PAYMENT_LIVE_ENABLED = 'false'
# Tiêm MOMO_PARTNER_CODE cùng hai khóa qua kho bí mật của tiến trình.
$env:MOMO_REDIRECT_URL = "$base/api/payments/momo/return"
$env:MOMO_IPN_URL = "$base/api/payments/momo/ipn"
$env:MOMO_IPN_IPS = ''
$env:MOMO_HEALTH_ORDER_ID = ''
$env:PAYMENT_TTL_MINUTES = '30'
$env:PAYMENT_LIMIT_VND = '200000'
$env:PAYMENT_DAILY_LIMIT_VND = '500000'
~~~

`MOMO_ACCESS_KEY` và `MOMO_SECRET_KEY` được đọc trực tiếp bằng `os.getenv`. Nếu chưa dùng kho bí mật, nhập ẩn trong chính cửa sổ đó. Người vận hành chỉ chạy lệnh khởi động sau khi cả hai lần nhập thành công.

~~~powershell
function Set-MerchantSecret([string] $Name) {
    $inputValue = Read-Host $Name -AsSecureString
    try {
        if ($inputValue.Length -eq 0) { throw 'Thiếu giá trị' }
        $cred = [System.Management.Automation.PSCredential]::new('merchant', $inputValue)
        [Environment]::SetEnvironmentVariable($Name, $cred.GetNetworkCredential().Password, 'Process')
    } finally { $inputValue.Dispose() }
}
Set-MerchantSecret MOMO_ACCESS_KEY
Set-MerchantSecret MOMO_SECRET_KEY
.\venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --no-access-log --no-proxy-headers
~~~

Bộ điều hợp tự chọn `https://test-payment.momo.vn`. Không có biến để tự điền miền API cổng. IPN và trang quay lại đã được gửi trong yêu cầu tạo phiên. Nếu hồ sơ nhà bán có yêu cầu khai báo trước, đăng ký đúng hai URL đó. Khi đổi đường hầm, cập nhật URL, khởi động lại và tạo đơn mới sau khi xử lý các đơn cũ. Không chạy hai môi trường chung DB.

**Kiểm tra trước khi mua:** đăng nhập học viên và mở So sánh gói. Kiểm tra `GET /api/payments/mode` trong phiên đã xác thực, mong đợi `payment_provider=momo`, `payment_mode=sandbox`, `sandbox=true`. Đối chiếu với nhãn web, Expo và tab Thanh toán trong quản trị. Nếu là `disabled`, `mock`, `live`, hay có cảnh báo thu tiền thật, dừng trước khi bấm thanh toán. Chế độ sandbox chỉ xác nhận cấu hình cục bộ. Phải tạo được phiên ở miền thử và nhận IPN mới chứng minh kết nối.

**Expo:** dùng tài khoản học viên thử và API thử qua mạng riêng. Trên thiết bị vật lý, `localhost` là điện thoại. Dùng máy chủ thử HTTPS hoặc cấu hình LAN giới hạn bằng tường lửa và `ALLOWED_HOSTS` theo [README](../README.md). Đặt `EXPO_PUBLIC_API_URL` trỏ tới API kết thúc bằng `/api`, khởi động lại Metro. Đường hầm hai tuyến không phục vụ API đăng nhập. Nếu liên kết mở app chưa đăng ký trên bản Expo đang dùng, quay lại ứng dụng bằng tay và kiểm tra lịch sử.

## 5. Thanh toán lần đầu và kiểm tra kết quả

**Luồng cần kiểm chứng:** học viên xác nhận giá → backend lưu đơn → MoMo mở ví → MoMo gửi IPN cho backend → backend ghi giao dịch và cấp kỳ gói → web/Expo đọc trạng thái. Đường quay lại có thể đến trước hoặc sau IPN.

**Nếu chưa tạo được phiên**, kiểm tra đúng môi trường, đúng quyền ví thử, các khóa đã có trong tiến trình và trường chữ ký nêu ở đầu trang. Ghi mã đơn và liên hệ MoMo qua kênh hỗ trợ đã xác thực. Nếu chưa có tiền thu, giữ đơn chờ để tra cứu. Không ký giả IPN trên Sandbox.

1. Ghi lại gói đang dùng, phiên bản, ngày hết hạn và kỳ đã xếp lịch của tài khoản thử. Chọn một gói **đang bán** trên So sánh gói. Ví dụ, nếu giao diện báo 49.000 ₫, phải thấy đúng 49.000 ₫ bên MoMo Test. Giá do máy chủ xác định.
2. Xác nhận một lần. Ở lịch sử, ghi mã đơn nội bộ. Kiểm tra tên miền trang thanh toán đúng `test-payment.momo.vn`. Nếu tên miền lạ, sai tiền, ứng dụng ví thường mở ra hoặc thấy yêu cầu chuyển tiền thật, đóng trang và báo QA.
3. Dùng ví MoMo Test xác nhận trên màn hình được cổng cung cấp. Trên web có thể quét mã bằng thiết bị thử. Trên Expo, mở trình duyệt ngoài và quay lại ứng dụng. Thử một lượt đóng trình duyệt ngay khi hoàn thành để kiểm tra đường máy chủ nhận IPN độc lập.
4. Tra cứu trong **Lịch sử thanh toán → Chi tiết đơn**. Đối chiếu `GET /api/payments/orders/{code}` và `GET /api/payments/subscription` bằng phiên của chủ đơn. Kỳ vọng trạng thái `paid`, đúng giá, đúng phiên bản, đúng một kỳ mới. Nếu đã có gói, kiểm tra kỳ hiện tại và kỳ sau theo bản xem trước. Kiểm tra giới hạn gói và danh sách tính năng trên web lẫn Expo.
5. Admin mở **Quản trị AI → Thanh toán**, đối chiếu mã đơn với lịch sử MoMo, kiểm tra số tiền, thời điểm truy vấn, số đơn lệch. Xem mục 8 để xử lý khi người dùng đã trả nhưng còn chờ.

### Thử trực tiếp qua API khi cần kiểm tra khác biệt giữa web và Expo

Dùng công cụ gọi API nội bộ đã có phiên đăng nhập. Tắt lưu lịch sử yêu cầu, đồng bộ và ghi nội dung. Không đưa token vào dòng lệnh. Tất cả đường dẫn sau đều tính từ gốc máy chủ.

| Việc cần làm | Yêu cầu | Cần quan sát |
|---|---|---|
| Tra danh mục | `GET /api/payments/packages` | Dùng `package_code`, `version` và `price_vnd` trong `items`. Gói miễn phí trong bảng so sánh không phải lựa chọn mua. |
| Tạo đơn | `POST /api/payments/orders`, JSON bên dưới | HTTP 201. Lưu mã `code` và thời hạn `expires_at` cho ca thử. URL `redirect` có thể dùng để thanh toán, coi như dữ liệu nhạy cảm. |
| Kiểm tra khi mất phản hồi | `GET /api/payments/orders`, rồi `GET /api/payments/orders/{code}` | Có thể đã có đơn dù yêu cầu tạo phiên bị lỗi. Kiểm tra trước khi thử lại. |
| Tiếp tục | `POST /api/payments/orders/{code}/resume` bằng tài khoản chủ đơn | Dùng lại phiên chưa hết hạn. Khóa tạo phiên trả 409 nếu yêu cầu khác đang thực hiện. |
| Hủy tại ứng dụng | `POST /api/payments/orders/{code}/cancel` với `{"confirm":true,"reason":"QA huy don dang cho"}` | Sau khi xác nhận hủy, kiểm tra lại trạng thái tại cả hai phía. Hủy cục bộ không chứng minh cổng đã ngừng thu. |

~~~json
{
  "package_code": "standard",
  "version": 1,
  "request_key": "uat-sandbox-0001"
}
~~~

Thay mã gói và phiên bản bằng dữ liệu vừa đọc. Tạo một `request_key` ngẫu nhiên cho **mỗi ý định mua**, dùng 8–64 ký tự chữ ASCII, số, gạch ngang hoặc gạch dưới. Có thể dùng tiêu đề `Idempotency-Key` thay cho trường trong JSON. Nếu mất phản hồi, giữ nguyên khóa và dữ liệu. Không gửi giá, mã người dùng, thời hạn hoặc quyền lợi từ máy khách. Thử thêm `amount` để kiểm tra máy chủ trả 422.

## 6. Kịch bản nghiệm thu

Chạy kiểm thử tự động trước, sau đó làm ca thành công trên cả web và Expo, cuối cùng kiểm tra các nhánh lỗi. Dùng DB thử riêng cho ca bị mất IPN. Nếu cố tình chặn callback, cổng có thể tiếp tục gửi lại sau khi khôi phục.

Đánh dấu từng hàng **Đạt / Lỗi / Chưa chạy / Không áp dụng**. Trạng thái chữ nhỏ trong bảng là giá trị API. Chỉ dùng thông báo do MoMo gửi hoặc dữ liệu trong bộ kiểm thử cô lập. Khi MoMo Sandbox không hỗ trợ ép một kết quả, lưu bằng chứng tự động và ghi rõ ca Sandbox còn thiếu.

| Mã | Cách thử | Điều kiện đạt |
|---|---|---|
| T01 | Đăng nhập học viên, mở trang mua trên web và Expo. Kiểm tra cả vi/en, sáng/tối và màn hình hẹp. | Tên gói, VND, hạn, chế độ đúng. Thiếu khóa hoặc URL sai làm cổng bị khóa. |
| T02 | Mua bằng ví thử, quay lại bình thường. Làm lại trên Expo, đóng trình duyệt sau khi trả. | Đúng một giao dịch và một kỳ cho mỗi đơn. Quay lại ứng dụng lấy trạng thái từ máy chủ. |
| T03 | Quay về bằng URL trả có mã đơn đang chờ và tham số báo thành công trước khi trả. Dùng tài khoản học viên thứ hai đọc đơn đó. | Trang quay lại không cấp quyền. Tài khoản khác bị từ chối, không đọc được đơn. |
| T04 | Hủy ở ví, thử lại bằng ví thiếu số dư, để một đơn khác hết hạn. | Hủy `1006`, thiếu tiền `1001`, URL/QR hết hạn `1005` theo [mã kết quả](https://developers.momo.vn/v3/docs/payment/api/result-handling/resultcode/). Đơn tương ứng `cancelled`, `failed`, `expired` sau xác nhận cuối. Không cấp gói. Đóng trình duyệt đơn thuần vẫn có thể để đơn chờ. |
| T05 | Mở trang giả lập, chọn thông báo đến chậm. Dùng kiểm thử tự động cho IPN lặp, hai IPN đồng thời và lỗi đến sau thành công. | Chỉ một lần cấp. Sự kiện cũ không hạ đơn đã trả. Mở lại trang không nhân đôi kỳ. |
| T06 | Kiểm thử ngoại tuyến chữ ký sai, sai đối tác, mã yêu cầu, tiền, tiền tệ, ID giao dịch và thời gian. | Loại IPN giả. Khoản có chữ ký đúng nhưng sai tiền phải vào đối soát. Không cấp quyền. |
| T07 | Dùng kiểm thử IPN đến muộn sau khi hết hạn và đã hủy. | Ghi nhận chứng cứ khoản thu, chuyển kiểm tra thủ công. Không tự gia hạn đơn. |
| T08 | Gửi cùng yêu cầu tạo đồng thời rồi thử dùng lại khóa với phiên bản khác. Mô phỏng mất kết nối sau khi cổng nhận. | Một đơn và một thao tác từ xa. Khi thử lại cùng thao tác, giữ cùng mã. Xung đột trả 409. Không mở cổng lần nữa khi chưa rõ kết quả. |
| T09 | Chặn IPN trong khi đơn còn hạn rồi yêu cầu kiểm tra lại. | Chỉ cấp gói một lần khi truy vấn có đủ bằng chứng. Thiếu thông tin hoặc quá hạn phải đối soát. Phát lại IPN để kiểm tra chống trùng. |
| T10 | Dùng mô phỏng cho IPN ký đúng thiếu đơn, thiếu tiền phía cổng, lệch tiền hoặc mã giao dịch, và báo cáo hoàn sai. Chạy đối soát thêm lần nữa. | Đơn lệch hiện đầu báo cáo. Khoản thu thiếu đơn không bị nhân đôi, không cấp quyền. So sánh với CSV và sổ cổng. |
| T11 | Kiểm tra giới hạn tạo đơn, trần mỗi đơn/ngày, IPN quá tần suất và IP ngoài danh sách bằng fixture. Hạ ngưỡng cảnh báo tại máy thử rồi khôi phục. | 409 khi vượt trần, 429 khi quá tần suất, 403 nếu nguồn bị chặn. Admin nhận cảnh báo. Không gọi cổng khi bị chặn trước tạo phiên. |
| T12 | Thử hoàn một phần, gửi lặp, hoàn hết phần còn lại, hoàn quá số dư và mất phản hồi. | Theo mục 7. Không ghi nợ lần hai khi bấm lặp. Kiểm tra lý do và nhật ký admin. |
| T13 | Học viên gọi API monitor, báo cáo, CSV, hoàn tiền. Admin xem lại các tuyến được phép. | Học viên bị từ chối. CSV không chứa khóa, số thẻ, thông tin định danh người mua hoặc payload IPN. |
| T14 | Chạy bộ kiểm thử từ chối khóa thử ở chế độ thật, phản hồi tạo phiên có chữ ký chưa rõ, miền giả và timeout. | Mọi ca khóa sai đều bị chặn. Không gọi môi trường thật. |
| T15 | Mua lại cùng gói, mua gói cao hơn, hạ khi hết kỳ, kiểm tra hồ sơ cũ và lịch sử giá. | Mỗi đơn giữ giá/phiên bản lúc tạo. Lịch có hiệu lực đúng bản xem trước, không hoàn tự động hoặc tự thu kỳ sau. |

Trên MoMo, IPN được gửi đến máy chủ và phải xác minh chữ ký. [Quy định phản hồi IPN](https://developers.momo.vn/v3/docs/payment/api/result-handling/notification/) yêu cầu **HTTP 204, không nội dung, trong 15 giây**. Mã 204 có thể là xác nhận đã nhận bản lặp hoặc đã đưa vào kiểm tra. Quyền lợi phải được xác minh riêng. Trạng thái trung gian như `1000` và `7000` tiếp tục chờ. Trường hợp `9000` cần đối chiếu quy tắc một bước của đúng hợp đồng trước khi nghiệm thu. Nhánh hiện tại coi mã này là thành công với `autoCapture=true`. Dừng nếu hồ sơ đối tác dùng ủy quyền rồi thu tiền hai bước.

<a id="refund"></a>
## 7. Thử hoàn tiền an toàn

Dùng đơn **đã trả của học viên thử**, cổng đang ở đúng môi trường tạo đơn, không có lệch đang mở. Tab Thanh toán hiện phục vụ theo dõi và tải báo cáo. Luồng ghi hoàn tiền đi qua API admin có xác thực. Trước khi gửi, người thao tác phải thấy hộp xác nhận nêu mã đơn, VND, số dư hoàn, ảnh hưởng đến gói và lý do. Nếu giao diện hiện tại thiếu nút này, dùng trình gọi API nội bộ có bước duyệt, xác nhận và ghi nhật ký, hoặc kiểm thử tự động. Không công khai API quản trị ra đường hầm.

1. Kiểm tra `GET /api/admin/ai/orders/{code}` bằng phiên admin. Xác nhận môi trường thử, đơn đã trả, số tiền và số đã hoàn. Lấy một đơn ví thử 49.000 đồng nếu có. Ví dụ hoàn trước 10.000 đồng. Máy chủ tính số dư, chỉ cho phép hoàn MoMo từ 1.000 đồng theo bộ điều hợp. Xác nhận thêm giới hạn theo phương thức trong [tài liệu hoàn tiền](https://developers.momo.vn/v3/docs/payment/api/payment-api/refund/).
2. Sau khi duyệt, gọi `POST /api/admin/ai/orders/{code}/refunds`. Ví dụ dưới dành riêng cho đơn thử có số dư đủ. Giá trị `request_key` phải duy nhất trên toàn hệ thống. Tạo khóa mới cho lần hoàn hợp lệ tiếp theo. Không đưa email, khóa, mã phiên hoặc thông tin ví vào lý do.

~~~json
{
  "amount": 10000,
  "confirm": true,
  "reason": "QA-SB-012: kiểm tra hoàn một phần",
  "request_key": "qa-sb-refund-012-a"
}
~~~

3. Đối chiếu trạng thái hoàn, giao dịch trong MoMo thử, số tiền thực hoàn, quyền gói và nhật ký. Khi hoàn một phần thành công, đơn ở trạng thái `partially_refunded`. Gửi lại đúng yêu cầu cũ chỉ trả kết quả đã lưu. Gửi cùng khóa với số tiền khác phải bị từ chối. Thử hoàn hết phần còn lại với xác nhận mới. Sau hoàn đủ, đơn `refunded`, kiểm tra kỳ của đơn bị thu hồi và lịch gói khác được tính lại.
4. Khi mất phản hồi hoặc trạng thái `pending`/`review`, ngừng gửi thêm yêu cầu hoàn. Sau hơn 10 phút, tác vụ nền chuyển khoản hoàn còn treo sang kiểm tra. Đối chiếu mã hoàn, số tiền và trạng thái trong M4B với báo cáo. Chuyển cho người có thẩm quyền cùng MoMo nếu hai phía chưa thống nhất. Không sửa trực tiếp bảng đơn hoặc cấp/bỏ gói để bù.

<a id="monitor"></a>
## 8. Đọc nhật ký, theo dõi và đối soát

**Khi người học báo đã trả:** lấy mã đơn từ lịch sử → tra chi tiết đơn bằng đúng tài khoản → admin mở `/admin/ai/payments` → tìm mã đơn trong hàng lệch hoặc CSV → kiểm tra giao dịch phía MoMo bằng cùng mã đơn. So sánh tiền VND, thời điểm và phần cuối mã giao dịch nếu có. Xem `GET /api/admin/ai/orders/{code}` để biết chuỗi sự kiện, trạng thái trước/sau, các lần hoàn và lý do cần xem xét. Đơn mất ở phía ứng dụng có thể chỉ còn trong danh sách đối soát.

| Dấu hiệu | Diễn giải và cách xử lý |
|---|---|
| Cổng tắt hoặc 503 | Kiểm tra chế độ, cặp khóa trong đúng tiến trình, URL, giờ hệ thống và cấu hình đối tác. Lỗi tạo phiên có thể xảy ra sau khi đơn đã được lưu. Xem lịch sử trước. |
| 409 khi mở lại | Đọc mã lỗi. Phiên đang được tạo giữ khóa ba phút. Đơn khác phiên bản, chạm trần tiền hoặc đơn đang chờ kiểm tra cũng có thể trả 409. |
| IPN 400, 403, 404, 413, 415, 429 | Lần lượt kiểm tra JSON/chữ ký/thời gian, IP thực, tuyến và mã đơn, ngưỡng 8.192 byte, kiểu `application/json`, cửa sổ tần suất. Một thông báo sai định dạng có thể bị chặn trước bước đếm chữ ký. |
| IPN 204 nhưng giao diện chưa đổi | Kiểm tra đơn, số tiền, trạng thái cuối và kỳ được xếp lịch. Kiểm tra có nhầm DB hay tài khoản và liệu đơn đã quá hạn. |
| Tiền cổng có, tiền đơn trống hoặc chưa trả | Giữ mã đối chiếu, kiểm tra IPN và yêu cầu MoMo hỗ trợ xác minh. Chờ xác nhận hợp lệ. Không cấp gói bằng URL quay về hoặc chỉ dựa vào ảnh chụp ví. |
| Đơn đã trả nhưng cổng không xác nhận, tiền lệch hoặc trùng mã giao dịch | Ngừng hoàn tự động cho đơn đó. Kiểm tra môi trường, mã nhà bán, mã giao dịch và sao kê độc lập. Giao ca cho người phụ trách kèm thời điểm và mã nội bộ. |
| Không có lần kiểm tra mới | Kiểm tra revision DB, tiến trình FastAPI và cảnh báo `payment_reconciliation_failed` hoặc `billing_tick_failed`. Đồng bộ giờ hệ thống. Kiểm tra lưu lượng ra HTTPS và DNS của máy chủ. |

**Nhịp xử lý** trong [dịch vụ đối soát](../backend/app/services/payment_operations.py): sau khi tạo đơn, lần kiểm tra đầu dự kiến sau 2 phút. Tác vụ chạy xong một lượt rồi chờ 60 giây, lấy tối đa 25 đơn đến hạn. Đơn chờ thường được truy vấn sau 5 phút, đơn đã chốt sau 1 ngày. Có khoảng giữ việc 10 phút khi truy vấn. Khi cổng lỗi, lượt xử lý có thể kết thúc sớm. Nếu thanh toán tới sau hạn, chuyển kiểm tra thủ công. Giới hạn thời gian đơn ở ứng dụng và thời hạn mã QR của MoMo có thể khác nhau.

**Cách đọc cảnh báo:** mở tab Thanh toán bằng phiên admin. Các chỉ số từ `GET /api/admin/ai/payments/monitor` dùng ngưỡng trong [tệp cấu hình mẫu](../backend/env.example). Số lần gọi và tỷ lệ lỗi tính cả lần thử lại đã được ghi nhận. Đơn kẹt và sai lệch là số hiện tại. Kiểm tra ứng dụng có thông báo ở tài khoản admin đang hoạt động. Cùng loại cảnh báo được chống trùng theo người nhận, nhà cung cấp và giờ.

| Biến cấu hình | Mặc định | Ý nghĩa |
|---|---:|---|
| `PAYMENT_ALERT_REJECTED` | 5 | Số IPN bị từ chối ở bước xác thực trong 24 giờ |
| `PAYMENT_STUCK_MINUTES` / `PAYMENT_ALERT_STUCK` | 10 / 5 | Phút chờ trước khi tính là kẹt và số đơn kẹt còn hạn để cảnh báo |
| `PAYMENT_ALERT_DISCREPANCIES` | 1 | Đơn cần kiểm tra và khoản thu thiếu đơn |
| `PAYMENT_ALERT_ERROR_PERCENT` | 20 | Phần trăm lỗi gọi cổng trong 24 giờ |
| `PAYMENT_ORDERS_PER_MINUTE` / `PAYMENT_IPN_PER_MINUTE` | 5 / 120 | Khóa tạo đơn mới mỗi tài khoản và thông báo IPN mỗi phút theo cổng |
| `PAYMENT_LIMIT_VND` / `PAYMENT_DAILY_LIMIT_VND` | 200.000 / 500.000 | Trần mỗi đơn và tổng đơn tạo trên một học viên theo ngày `APP_TIMEZONE`. Đơn hủy vẫn tính. |

Tải CSV đối soát bằng nút trong tab. Tệp có mã đơn và số tiền, cần giới hạn người nhận. Khi vượt 50.000 dòng, tuyến xuất từ chối. Phân trang API `GET /api/admin/ai/payments/reconciliation?limit=25&offset=0` bằng phiên được phân quyền. Báo cáo doanh thu và danh sách chênh lệch phục vụ hai mục đích riêng. Cần đối chiếu thêm báo cáo nhà bán để phát hiện khoản thiếu cả đơn và IPN.

**Ba nơi tra cứu khi có lỗi**

1. **Lịch sử đơn và nhật ký quản trị.** Mã đơn nằm trong chi tiết đơn. Nhật ký quản trị cho biết người yêu cầu hoàn, lý do và kết quả đã ghi. Kiểm tra dấu thời gian ở cùng múi giờ. Một yêu cầu hoàn đã ghi nhận vẫn có thể đang chờ cổng.
2. **Nhật ký máy chủ và proxy.** Đối chiếu thời điểm và loại lỗi trong đầu ra của tiến trình API. Ở proxy chỉ giữ tên tuyến, phương thức, mã HTTP, thời gian xử lý và mã tương quan nội bộ đã lọc. Nếu dùng lệnh tắt access log bên trên, lấy mã HTTP từ phép thử hoặc công cụ của nhà bán. Không bật ghi toàn bộ request để tìm lỗi.
3. **Báo cáo MoMo.** Kiểm tra số tiền gốc, hoàn và thời điểm cổng nhận theo mã đơn. Ghi lại chênh lệch giữa báo cáo, sổ giao dịch và quyền gói. Bộ đếm theo phút được dọn sau hai ngày. Lưu bằng chứng cần thiết theo chính sách nội bộ ngay khi phát hiện lỗi.

Ví dụ đối soát: đơn 49.000 đồng nhưng ví báo đã thu 50.000 đồng. Kiểm tra trên M4B, giữ đơn để xử lý thủ công và ghi lại quyết định.

## 9. Kết thúc phiên thử

**Phiếu ca kiểm thử mẫu** — nhân bản mỗi dòng theo thiết bị và môi trường. Sau khi lọc bằng chứng nhạy cảm, lưu mã tham chiếu hồ sơ thay vì dán nội dung phản hồi.

| Mã ca · môi trường · bản dựng | Thời điểm · thiết bị | Đơn thử · VND | Mong đợi | Quan sát · số kỳ · tiền hoàn | Kết luận · người kiểm tra |
|---|---|---|---|---|---|
| T02 · MoMo Test · … | … | … | Một IPN hợp lệ, cấp một kỳ | … | Chưa chạy · … |
| T05 · Mock · … | … | … | Gửi lặp, cấp đúng một kỳ | … | Chưa chạy · … |

- Ghi **môi trường, phiên bản mã, thời gian và múi giờ, mã ca, mã đơn nội bộ, số tiền, trạng thái cổng, trạng thái đơn, số kỳ cấp, số hoàn, kết quả mong đợi/thực tế, người duyệt**. Tách các ca mô phỏng và các ca thực sự chạy trên Sandbox. Chỉ gửi bằng chứng đã che dữ liệu theo kênh bảo mật MoMo chấp thuận.
- Đóng tạo đơn, chờ IPN và đối chiếu hết khoản đang chờ. Giữ danh sách đơn còn vướng. Sau khi xong mới ngừng đường hầm, ngừng Caddy và bỏ URL tạm phía đối tác nếu đã đăng ký.
- Dừng backend của ca thử. Chạy `Remove-Item Env:MOMO_PARTNER_CODE,Env:MOMO_ACCESS_KEY,Env:MOMO_SECRET_KEY -ErrorAction SilentlyContinue` để xóa **hai biến trong phiên PowerShell đó**, hoặc đóng cửa sổ. Kiểm tra tiến trình con đã dừng. Nếu tiếp tục thử ngoại tuyến, dùng cấu hình mock riêng ở mục 1. Gửi kết quả UAT cho MoMo qua đầu mối tích hợp trước khi xét mở bán.


## Kiểm tra bổ sung khi có phiên QR

1. Chạy từ backend trong DB thử biệt lập: `venv/Scripts/python.exe -m pytest -q tests/test_momo_controls.py tests/test_momo_gateway.py`. Dữ liệu giả. Khi có M4B, làm theo [hướng dẫn thử chính thức](https://developers.momo.vn/v3/docs/payment/onboarding/test-instructions/) để nghiệm thu riêng.
2. Cấp ba thông tin xác thực cho môi trường tiến trình. Giữ `MOMO_REQUEST_TYPE=captureWallet`. Kiểm tra lại HTTPS và tên miền. Tạo đơn. Dùng trình đọc ngoại tuyến trên máy thử để so sánh nội dung PNG với dữ liệu QR của MoMo. Không ghi log mã, lưu ảnh hoặc tải mã lên trang giải mã. Thử quét trực tiếp từ ví thử trên thiết bị thứ hai. Ghi lại mã đơn nội bộ và trạng thái, không ghi URL.
3. Mở lại hai lần trước hạn, kiểm tra phiên cũ. Xác minh chữ ký sai nhận ACK ở lớp IPN nhưng không kích hoạt. Khi chặn IPN, thử truy vấn đơn còn hạn, sai số tiền và quá hạn. Kiểm tra danh sách xử lý, lịch sử, quyền gói và CSV. Hoàn một phần và phần còn lại với hai khóa riêng, lặp đúng khóa. Xác nhận số dư ví và sổ hoàn trong M4B. Kết quả chưa chắc chắn thì ngừng gửi, chờ đối soát.
4. Kiểm thử công tắc bằng tài khoản quản trị. Xác minh các đơn đã phát trước khi dừng vẫn nhận thông báo. Chỉ hạ đường hầm khi hết đơn có thể nhận IPN. Cần xin quyền trường QR và mở ứng dụng cho đúng mã nhà bán khi chuẩn bị sản xuất.
