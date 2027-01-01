# Danh sách kiểm tra trước khi thu tiền thật qua MoMo

**Trạng thái mặc định: CHƯA DUYỆT.** Áp dụng riêng cho từng mã nhà bán, phiên bản backend và kênh bán gói AI. Chỉ người có thẩm quyền của đơn vị mới được cho phép dùng tiền thật. Tài liệu này là công cụ kiểm soát triển khai, **không phải tư vấn pháp lý hay thuế**. Cần pháp chế và kế toán xác nhận các nghĩa vụ theo loại hình, thị trường và ngày mở bán.

| Thông tin biên bản | Điền trước khi họp duyệt |
|---|---|
| Mã đợt, phiên bản, revision DB, ngày giờ và múi giờ | … |
| Đơn vị thu tiền, kênh và thị trường được duyệt | … |
| Người duyệt kinh doanh / kỹ thuật / tài chính / vận hành | … |
| Người có quyền dừng ngay, kênh trực và người thay thế | … |
| Ngân sách thử thật tối đa, trần số đơn, giờ bắt đầu và hạn kết thúc | … |
| Nơi lưu bằng chứng hạn chế truy cập, lịch kiểm tra tiếp theo | … |

Mỗi ô cần người chịu trách nhiệm, thời điểm và tham chiếu bằng chứng. Không ghi giá trị khóa, tài khoản ví, thông tin thẻ hoặc dữ liệu cá nhân vào biên bản. Ô chưa rõ chặn mở bán. Với mục không áp dụng, lưu lý do và người phê duyệt.

## 1. Bốn điều kiện phải giải quyết trước khi bật chế độ thật

- [ ] **Nghiệm thu MoMo Sandbox.** Đã chạy [hướng dẫn Sandbox và ma trận T01–T15](momo-sandbox.md) bằng tài khoản đối tác và ví thử. Có kết quả UAT, thanh toán, hủy, hoàn, IPN lặp, đối soát và phản hồi từ MoMo. Có danh sách riêng các tình huống chỉ mô phỏng. Lưu xác nhận cho phép thử sản xuất theo [quy trình tích hợp](https://developers.momo.vn/v3/docs/payment/api/wallet/onetime/).
- [ ] **Chữ ký phản hồi tạo phiên.** MoMo đã xác nhận bằng văn bản lược đồ phản hồi áp dụng cho đối tác ở cả hai môi trường. [Bộ điều hợp](../backend/app/services/momo_gateway.py) hiện từ chối phản hồi tạo phiên có `signature`, vì [mẫu ký và ví dụ JSON](https://developers.momo.vn/v3/vi/docs/payment/onboarding/integration-process/) chưa thống nhất. Nếu MoMo yêu cầu chữ ký này, cần tài liệu và mẫu chính thức, thay đổi bộ điều hợp rồi kiểm thử lại. Đổi biến môi trường không xử lý được tình huống đó.
- [ ] **Có giao dịch sản xuất làm mốc kiểm tra.** `MOMO_HEALTH_ORDER_ID` phải là **orderId phía nhà bán** của đơn thật đã thanh toán thành công, đúng đối tác và truy vấn được trên môi trường thật. Đơn thử, mã giao dịch `transId`, mã hoàn hoặc mã tùy ý đều không dùng được. Nếu đơn vị chưa từng thu tiền, đề nghị MoMo thống nhất cách tạo hoặc cung cấp một đơn UAT thật hợp lệ ngoài luồng bán công khai. Cần hạn mức và phê duyệt chi riêng nếu có tiền thật. Nếu chưa có đơn mốc, giữ cửa bán đóng. Bản hiện tại chưa thể tự khởi tạo đơn thật đầu tiên để làm mốc.
- [ ] **Có cách đối soát độc lập và xử lý bằng người.** IPN có chữ ký và truy vấn máy chủ đã xác thực đều có thể chốt đơn khi khớp đầy đủ. Phải có người nhận việc khi truy vấn báo đã thu nhưng thiếu IPN, báo cáo cổng có khoản thiếu đơn, tiền về muộn hoặc không rõ kết quả hoàn. Xác nhận cách yêu cầu phát lại IPN, nhận báo cáo và liên hệ MoMo. Tab quản trị hiện hiển thị hàng kiểm tra và xuất CSV. Không có nút ép đơn thành công.

## 2. Kinh doanh, thuế và quyền lợi người mua

- [ ] **Đại diện doanh nghiệp:** xác minh chủ thể ký hợp đồng, hồ sơ kinh doanh, người được ủy quyền, thông tin đối tác và tài khoản nhận tiền. M4B đã xác thực và MoMo đã cấp quyền Production cho giải pháp ví thu một bước và quyền hoàn theo nhu cầu. Lưu mã hợp đồng, đầu mối vận hành và xác nhận nghiệm thu của MoMo. [Hồ sơ đối tác MoMo](https://developers.momo.vn/v3/vi/docs/payment/onboarding/merchant-profile/)
- [ ] **Kinh doanh và tài chính:** chốt phí từng giao dịch, phí hoàn, thuế trên phí, thời điểm chốt ngày, kỳ chuyển tiền, ngày nghỉ, xử lý treo, gian lận, khiếu nại và chênh lệch. Thống nhất nguồn báo cáo đối tác, phương thức ngân hàng xác nhận tiền về, thẩm quyền duyệt hoàn từng mức và quy tắc phân tách người tạo/người kiểm tra.
- [ ] **Kế toán:** xác định nghĩa vụ đăng ký và kê khai thuế, cách xác định doanh thu theo kỳ gói, thời điểm lập và gửi hóa đơn, điều chỉnh khi hoàn một phần/toàn bộ, lưu chứng từ. Chạy thử hồ sơ bán và hoàn với hệ thống hóa đơn. Biên nhận của ứng dụng chỉ dùng tra cứu giao dịch. [Luật Quản lý thuế](https://vanban.chinhphu.vn/default.aspx?classid=1&docid=216541&pageid=27160) · [Tra cứu quy định hóa đơn, chứng từ](https://vanban.chinhphu.vn/?docid=218689&pageid=27160)
- [ ] **Pháp chế:** rà soát nghĩa vụ thông báo hoặc đăng ký website/ứng dụng, danh tính đơn vị bán, hợp đồng từ xa, cách sửa lựa chọn trước khi trả tiền, chính sách khiếu nại và thời hạn trả lời. Xác nhận phần áp dụng với người học chưa đủ tuổi, người đại diện và khu vực bán. Lưu kết luận theo quy định còn hiệu lực tại thời điểm mở bán. [Cổng quản lý thương mại điện tử](https://online.gov.vn/) · [Luật Thương mại điện tử](https://vanban.chinhphu.vn/?docid=216503&pageid=27160) · [Luật Bảo vệ quyền lợi người tiêu dùng](https://vanban.chinhphu.vn/?classid=1&docid=208363&pageid=27160)
- [ ] **Sản phẩm:** công bố trước khi người mua xác nhận tên gói, giá cuối cùng bằng đồng, thuế/phí nếu có, ngày bắt đầu và kết thúc, quyền lợi, giới hạn AI, cách xử lý kỳ còn dư, hạ gói, hủy và hoàn. Kiểm tra người mua biết hệ thống hiện thanh toán từng lần, không tự động gia hạn. Có địa chỉ hỗ trợ và bản điều khoản lưu theo phiên bản.
- [ ] **Bảo vệ dữ liệu:** duyệt sơ đồ dữ liệu qua MoMo, proxy, báo cáo, sao lưu và nhà thầu. Chốt mục đích, căn cứ xử lý, quyền truy cập, thời gian lưu/ẩn danh, xử lý quyền người dùng và sự cố. Kiểm tra dữ liệu cá nhân khi xuất báo cáo và gửi hỗ trợ. [Luật Bảo vệ dữ liệu cá nhân](https://vanban.chinhphu.vn/default.aspx?classid=1&docid=214590&pageid=27160&typegroupid=3)
- [ ] **Web, iOS, Android:** xét riêng từng kênh, quốc gia và cách phân phối. Gói AI mở quyền số trong ứng dụng. Kiểm tra điều kiện mua trong ứng dụng, liên kết thanh toán bên ngoài và ngoại lệ áp dụng. Chỉ phát hành trên kênh đã được duyệt. Nếu mới duyệt web, kiểm tra máy chủ thực sự chặn mua trên kênh chưa duyệt. Bộ chọn cổng hiện dùng chung web và Expo. Nếu chưa cách ly được, dừng phát hành. [Apple App Review Guidelines, mục 3.1](https://developer.apple.com/app-store/review/guidelines/) · [Chính sách thanh toán Google Play](https://support.google.com/googleplay/android-developer/answer/9858738?hl=en)

## 3. Tên miền, mạng và dữ liệu

- [ ] Dùng miền chính thức do tổ chức kiểm soát, HTTPS chứng thư hợp lệ, tự gia hạn và có cảnh báo trước khi hết hạn. Kiểm tra DNS từ mạng ngoài. Xác thực hai URL công khai với MoMo, giữ ổn định trong thời gian đối soát, kể cả khi đóng bán.
- [ ] Cho phép `GET /api/payments/momo/return` và `POST /api/payments/momo/ipn` đúng đường dẫn, không chèn xác thực trình duyệt hay chuyển hướng lên IPN. Kiểm tra JSON thô đi qua proxy, giới hạn 8.192 byte tại ứng dụng. IPN hợp lệ được ghi rồi trả 204 trong 15 giây. Đặt giới hạn kích thước và tần suất tại biên. Duy trì kiểm HMAC, thời gian, mã đơn, đối tác, giao dịch, số tiền và VND. Kiểm tra phát lại và đồng bộ NTP. [Thông báo thanh toán](https://developers.momo.vn/v3/docs/payment/api/result-handling/notification/)
- [ ] Xác minh danh sách IP nguồn hiện hành từ MoMo cho Production và cấu hình đúng tại biên mạng. Khi dùng `MOMO_IPN_IPS`, xác nhận backend thấy đúng IP nguồn qua chuỗi proxy tin cậy, từng IP tách bằng dấu phẩy. Kiểm tra từ chối nguồn giả, đồng thời bảo đảm IPN hợp lệ đi qua. Phân biệt luồng MoMo gọi vào và backend gọi ra. Chỉ cho phép egress cần thiết qua TLS tới `payment.momo.vn`. HTTP client cổng đặt `trust_env=False`.
- [ ] Che chuỗi truy vấn trang quay lại và đường dẫn có vé. Tắt thu thập nội dung, cookie, tiêu đề xác thực, URL thanh toán, giá trị chữ ký tại proxy, APM, báo lỗi và phân tích hành vi. Xác nhận trên máy chủ, trình duyệt và ứng dụng. Không lưu số thẻ, PIN, OTP, dữ liệu ví hoặc khóa cổng.
- [ ] Chạy web/Expo đã hỗ trợ MoMo, kiểm tra nhãn chế độ, đơn vị VND, chấp thuận rõ số tiền và màn hình lịch sử khi trình duyệt đóng. Trang quay lại chỉ dẫn tới màn hình trạng thái có xác thực. Kiểm tra URL kết thúc đúng mã đơn và app link trên thiết bị thật.
- [ ] Dùng DB, cache, hàng chờ, tài khoản, thông báo và tên miền tách biệt. Xác minh **quyền gói** của mọi tài khoản sản xuất trước mở bán. Ứng dụng lọc báo cáo theo cờ thử, nhưng quyền gói đã cấp thử có thể còn hiệu lực nếu tái sử dụng DB. Giữ toàn bộ bằng chứng, không chuyển đơn thử thành đơn thật.
- [ ] Sao lưu và thử phục hồi vào môi trường tách biệt. Kiểm tra Alembic có một head, backend và worker dùng cùng schema. Ở bản này revision `0057` thêm hàng đợi, bảng chỉ số và khoản thiếu đơn. Áp dụng qua quy trình thay đổi DB đã duyệt. Revision này chủ động chặn hạ phiên bản để giữ dữ liệu tài chính.
- [ ] Chứng minh người học không thể truy cập API admin và CSV, đổi số tiền, chỉ định người khác, sửa kỳ hoặc tự gửi IPN. Kiểm tra tài khoản admin thực sự nhận thông báo, có thể tải báo cáo và xử lý lý do hoàn theo quy trình đã duyệt. Phân công người trực kể cả khi admin chưa đăng nhập.
- [ ] Đảm bảo ghi nhật ký và chống trùng cho tạo đơn, IPN, cấp gói và hoàn tiền. Ghi lại khóa chống trùng nghiệp vụ cho yêu cầu hoàn trong hệ thống xử lý nội bộ có kiểm soát. Che dữ liệu cá nhân trong lý do. Kiểm tra một yêu cầu gửi hai lần chỉ tạo một khoản hoàn.

### Kiểm soát backend 0059

- [ ] Sao lưu và thử phục hồi. Nâng từ 0058 lên 0059 theo quy trình duyệt. Cấp ba biến môi trường MoMo từ kho bí mật. Tách biệt bộ khóa, API, callback, dữ liệu và đơn kiểm tra sức khỏe của hai môi trường.
- [ ] **Danh sách tài khoản được mua khi chạy thật luôn bắt buộc**, kể cả khi đặt `PAYMENT_LIVE_TRIAL=false`. Trong Quản trị → Thanh toán, nhập chính xác email hoặc tên đăng nhập, kiểm tra trạng thái, nhập lý do và xác nhận lưu. Kiểm tra cả ca vừa rút quyền trước khi mở. Danh sách ban đầu rỗng, từ chối mua. Đặt ba trần nguyên đồng `PAYMENT_LIMIT_VND`, `PAYMENT_DAILY_LIMIT_VND`, `PAYMENT_GLOBAL_DAILY_LIMIT_VND`. Tính cả đơn đã hủy trong ngày tạo theo múi giờ ứng dụng.
- [ ] Admin đọc `GET /api/admin/ai/payments/controls` bằng phiên quản trị. Xác minh đúng provider. Gửi `PUT` cùng đường dẫn với các trường dưới đây qua công cụ nội bộ. Đây là ví dụ **đóng**. Dùng số phiên bản và danh sách ID tài khoản hiện tại từ GET khi chỉ muốn đóng.

```json
{"provider":"momo_live","version":0,"allowed":[],"paused":true,"confirm":true,
 "request_id":"6234534e-607b-4382-aab6-8ffb039ea39b","reason":"Tạm dừng để đối chiếu kết quả thử"}
```

- [ ] Thêm ID số tài khoản học viên thử vào `allowed`, loại ID đã rút quyền. Gửi lại cùng nội dung và UUID khi mất phản hồi. Mỗi thay đổi mới cần UUID mới, lý do và phiên bản mới nhất. Lỗi 409 cần đọc lại và xem ai vừa sửa. Kiểm tra nhật ký, thử tài khoản ngoài danh sách. Chỉ đặt `paused=false` khi có quyết định mở và kiểm tra cổng đạt.
- [ ] Khi gặp sự cố, đặt `paused=true` trước. Hệ thống chặn tạo và mở lại phiên. Mã đã gửi cho khách vẫn có thể được thanh toán. Giữ worker, IPN thật và khả năng hoàn để xử lý tiền đang đi. Liên hệ MoMo khi cần chặn tại cổng. Giữ hệ thống Sandbox tách riêng. Đối chiếu sao kê M4B độc lập và theo dõi tuần đầu.
- [ ] Chưa được duyệt thu thật khi chưa giải quyết xác minh phản hồi tạo phiên, quyền QR, hạn mã và tài khoản kiểm tra production với MoMo. Đây là hướng dẫn kỹ thuật, không phải tư vấn pháp lý hoặc thuế.

## 4. Cấu hình thật và thử có kiểm soát

**Giữ quầy đóng trong khi đổi cấu hình.** Chặn tạo đơn mới và tiếp tục thanh toán tại lớp phát hành hoặc proxy cho mọi khách chưa được duyệt. Chỉ mở nhóm QA được xác thực. Giữ đường IPN, truy vấn trạng thái, lịch sử và worker đối soát hoạt động. Các biến hạn mức áp dụng chung, không thay thế danh sách QA. Xác nhận người trực có thể khóa lại khi mất giao diện quản trị.

| Nhóm | Điều kiện nghiệm thu |
|---|---|
| Môi trường | `APP_ENVIRONMENT=production`, `PAYMENT_PROVIDER=momo`, `PAYMENT_MODE=live`, `PAYMENT_SANDBOX=false`. Chỉ người được phân quyền bật `PAYMENT_LIVE_ENABLED=true` sau khi đã duyệt UAT có giới hạn. |
| Đối tác | `MOMO_PARTNER_CODE` và hai biến môi trường tiến trình `MOMO_ACCESS_KEY`, `MOMO_SECRET_KEY` là bộ thật cùng nhà bán. Đối chiếu đúng môi trường trên M4B. Dùng kho bí mật riêng với quyền tối thiểu. Kiểm tra tài khoản có quyền tạo, truy vấn, hoàn và nhận IPN. |
| Callback | `MOMO_REDIRECT_URL=https://pay.tenmien.vn/api/payments/momo/return`, `MOMO_IPN_URL=https://pay.tenmien.vn/api/payments/momo/ipn`. Thay miền mẫu. Loại bỏ đường hầm tạm khỏi bản triển khai. |
| Bằng chứng cổng hoạt động | `MOMO_HEALTH_ORDER_ID` thuộc đúng nhà bán thật, đơn còn truy vấn được, đã thanh toán, có số tiền và mã giao dịch dương. Dùng mã đơn đối tác, không dùng `transId`. Kiểm tra không có dấu hiệu thông tin thử trong bộ khóa. |
| Hạn mức | Chốt bằng văn bản `PAYMENT_LIMIT_VND`, `PAYMENT_DAILY_LIMIT_VND`, `PAYMENT_TTL_MINUTES`, ngưỡng tạo đơn và IPN, múi giờ ngày kế toán. Giai đoạn đầu đặt trần đủ cho duy nhất khoản đã được duyệt trên mỗi tài khoản QA. Thực thi thêm hạn mức tổng của đợt thử tại lớp vận hành. |
| Tiến trình | Mọi bản sao API chạy cùng cấu hình. Tác vụ đối soát gọi API truy vấn bằng mã kiểm tra. Chỉ chấp nhận khi mã kết quả bằng 0, số tiền và mã giao dịch dương, phản hồi khớp định danh. Mỗi tiến trình nhớ kết quả 300 giây. Xác nhận ít nhất một chu kỳ làm mới trên từng tiến trình. |

### Thử chốt an toàn trước khi thu

- [ ] Trong kiểm thử cô lập, tắt cờ cho phép, thiếu một khóa, dùng cấu hình thử, thay HTTPS bằng HTTP hoặc làm truy vấn sức khỏe thất bại. Mỗi trường hợp phải khóa thanh toán. Web, Expo và quản trị hiển thị trạng thái phù hợp. Không được tự rơi về cổng khác.
- [ ] Giữ chặn bên ngoài, triển khai cấu hình đã duyệt. Kiểm tra `GET /api/payments/mode` với tài khoản đã xác thực trả `payment_mode=live`, `sandbox=false`, `payment_provider=momo`. Kiểm tra cảnh báo khi truy vấn lỗi và số lần gọi. Thiếu kết quả thăm dò hoặc nhận `disabled` thì dừng.
- [ ] Xác minh người dùng chỉ có thể mở trang trả tiền thuộc `https://payment.momo.vn/v2/gateway/pay`. Xác nhận nội dung giao dịch, vai trò đối tác, trạng thái thật, phí, quyền và ngày hiệu lực ở bước cuối trước khi bấm.
- [ ] Lưu bản cấu hình đã che và phiên bản bí mật. Có phương án dừng nhanh chỉ khóa tạo phiên. **Không đổi cổng toàn hệ thống trong khi còn IPN thật có thể đến.**

### Khi nào cần dừng ở bước cấu hình?

Nếu địa chỉ dùng HTTPS nhưng DNS trỏ vào mạng riêng, chứng thư chưa hợp lệ, IPN bị proxy từ chối hay MoMo chưa xác nhận mốc truy vấn, giữ chặn tạo đơn. Bộ kiểm tra URL chỉ kiểm tra cú pháp, bộ kiểm tra sức khỏe chỉ gọi truy vấn. Cần xác minh đường IPN từ bên ngoài và quyền hoàn riêng. Tiến trình API có thể phục vụ trang học bình thường trong khi chức năng thanh toán đang bị khóa.

## 5. Giao dịch thật đầu tiên trong ứng dụng

Thực hiện sau khi xử lý xong đơn kiểm tra sức khỏe ở mục 1. Đây là một lần thu thật được ủy quyền, có thể mất phí ngay cả khi hoàn đủ.

- [ ] Chọn người trả đã đồng ý và có quyền thử, gói, số tiền VND nhỏ nhất đã được duyệt, giờ thử và người kiểm tra độc lập. Gói có sẵn giá cao hơn ngân sách thì dừng. Chỉ dùng gói thử thương mại hợp lệ đã duyệt, ẩn với khách phổ thông và đáp ứng hạn mức nhà cung cấp. Mức tối thiểu kỹ thuật của ví trong bộ điều hợp là 1.000 ₫. Xác nhận mức tối thiểu theo hợp đồng và số tiền có thể hoàn trước khi thử.
- [ ] Giữ trang bán công khai đóng. Kiểm tra trạng thái ban đầu, số kỳ của người trả, số dư, tài khoản nhận và mã bản phát hành. Cho phép **một** lần xác nhận. Nếu chậm hoặc mất mạng, tra cứu đơn cũ trước khi có quyết định tiếp theo.
- [ ] Đối chiếu **bốn nơi**: ví người trả, giao dịch cổng, sổ đơn/giao dịch nội bộ và quyền gói có hiệu lực. So khớp VND, mã đơn, mã giao dịch, thời điểm, phiên bản, ngày bắt đầu/kết thúc. Kiểm tra một IPN được ghi nhận, chỉ một lần cấp gói. Tải lại hoặc quay về nhiều lần vẫn giữ nguyên kết quả.
- [ ] Kiểm tra số tiền quyết toán, phí và tiền thực về tài khoản ngân hàng theo đúng kỳ. Nếu kỳ quyết toán đến sau khi thử hoàn, kế toán phải giải thích cách ghi bù trên sao kê. Lưu hồ sơ hóa đơn và việc điều chỉnh.
- [ ] Thử hoàn thật **một lần có xác nhận** trên đơn vừa thu theo quy trình [hoàn tiền](momo-sandbox.md#refund), sau khi được duyệt và thấy rõ số tiền thật. Kiểm tra vai trò, xác nhận, lý do, khóa chống trùng, số tiền còn được hoàn, ghi nhận MoMo, số dư ví nhận lại, quyền bị thu hồi khi hoàn đủ và nhật ký admin. Hoàn một phần chỉ khi kế hoạch đã duyệt có thêm ca đó. Nếu còn mơ hồ thì khóa hoàn mới và chuyển người phụ trách.
- [ ] Đối chiếu lần nữa sau kỳ kiểm tra. Không để sai lệch chưa rõ nguyên nhân. Lưu kết quả và nhận quyết định của chủ sản phẩm, tài chính, vận hành và MoMo theo thỏa thuận. Sau đó mới cho nhóm khách giới hạn truy cập và mở rộng theo ngân sách đã duyệt.

## 6. Đối soát hằng ngày và tuần đầu

| Khi nào | Người phụ trách và việc cần ghi nhận |
|---|---|
| Trước khi mở | Vận hành xác minh cảnh báo và đường dẫn vào tab Thanh toán. Có giám sát từ ngoài cho API, tác vụ nền, lần đối soát cuối và chứng thư. Cảnh báo trong ứng dụng phụ thuộc chính worker đang giám sát. |
| Hai giờ đầu | Người trực xem bảng theo dõi mỗi 15 phút. Kiểm tra tỷ lệ lỗi và số lượt gọi, IPN sai chữ ký/định dạng, đơn kẹt, lệch tiền, thời gian chờ, số đơn thành công và số kỳ được cấp. Kiểm tra riêng từng máy chủ khi cân bằng tải. |
| Ngày 1 | Kế toán và kỹ thuật đối chiếu toàn bộ đơn với báo cáo MoMo và hoàn tiền trong cùng khoảng giờ. Xác nhận tài khoản ngân hàng nhận kết quả đúng kỳ. Trưởng ca duyệt từng sai lệch. |
| Ngày 2–7 | Chốt sổ hằng ngày, xem lại trần đơn/ngày, thông báo, thời gian giải quyết khiếu nại, đơn trễ, hoàn tiền và chi phí. Chỉ tăng trần khi có biên bản duyệt. Bàn giao từng khoản còn mở qua mã xử lý nội bộ. |
| Hết tuần đầu | Lưu bảng tổng kết thu gộp, hoàn, phí, tiền thực nhận, số chênh, đội chịu trách nhiệm và quyết định tiếp tục/giới hạn/dừng. Rà soát lại quyền admin và thu hồi quyền tạm. |

**Cách khớp sổ:** lấy CSV tại Quản trị AI → Thanh toán và báo cáo từ M4B theo đúng nhà bán, môi trường và ngày chốt. So khớp theo mã đơn và mã giao dịch qua kênh được phép. CSV chỉ chứa các cột phục vụ đối soát. Dùng chi tiết đơn để xem đuôi mã giao dịch, tiền hoàn và trạng thái. Giữ riêng ngày thanh toán, ngày hoàn và ngày cổng chuyển tiền. Không khớp chỉ theo số tiền hoặc ngày tạo đơn.

- **Tiền bán thuần** = tổng thu thành công trừ tổng hoàn thành công trong kỳ. **Tiền dự kiến về ngân hàng** = tiền bán thuần trừ các phí bị giữ lại, cộng/trừ điều chỉnh và chênh lệch thời điểm theo hợp đồng. Đối chiếu khoản hoàn bằng mã hoàn riêng. Ghi rõ số dư chuyển kỳ sau.
- **Chênh lệch:** ghi mã hồ sơ, mã đơn, số tiền hai phía, người xử lý, hạn xử lý và bằng chứng khép vụ việc. Khoản chỉ có trên sao kê có thể vắng trong CSV. Kiểm tra cả hai chiều. Hàng chờ tự động truy vấn từng đơn đã biết và tiếp nhận IPN hợp lệ thiếu đơn. Hãy yêu cầu MoMo hỗ trợ khi cần xác minh độc lập. Theo dõi riêng thời điểm kiểm cuối kể cả khi bảng đang báo 0 chênh lệch.
- **Cảnh báo:** kiểm tra [ý nghĩa chỉ số và ngưỡng](momo-sandbox.md#monitor). Thiết lập kênh đánh thức người trực ngoài ứng dụng. Thông báo được chống trùng theo giờ. Bật cảnh báo khi quá giờ đối soát, không có phản hồi IPN trong khi có thu, hoàn không rõ kết quả và số quyền tăng khác số đơn hợp lệ.

## 7. Dừng thu, quay lại thử và xử lý sự cố

**Khi dừng ngay:** nhầm môi trường hoặc tài khoản hưởng, dấu hiệu lộ khóa, thu sai giá, ghi nhận trùng, cấp sai quyền, mất IPN có tiền đã vào, sai lệch không giải thích được, không đối soát được trong khung đã duyệt hoặc yêu cầu từ nhà cung cấp. Người trực có quyền dừng trước khi chờ họp.

1. **Khóa hành động tạo tiền mới.** Chặn phía máy chủ và proxy `POST /api/payments/orders` và `POST /api/payments/orders/{code}/resume` trên mọi kênh. Dừng thao tác hoàn khi trạng thái cổng chưa rõ. Đóng đường thanh toán trên giao diện, kể cả phiên bản ứng dụng cũ. Kiểm tra từ bên ngoài rằng yêu cầu mới bị từ chối. Trang thanh toán đã phát vẫn có thể thu.
2. **Giữ IPN thật và khả năng tra cứu.** Duy trì nguyên miền, chứng thư, môi trường thật và bộ xác thực cho giao dịch đang bay. Giữ worker, lịch sử, kiểm tra gói và báo cáo. Chốt danh sách mã đơn chờ, đơn đã cấp, khoản hoàn, thời điểm chặn. Phối hợp MoMo khóa tạo phiên/thu mới tại đối tác khi cần. Nếu nghi lộ khóa, ưu tiên đình chỉ tại MoMo và cô lập dữ liệu chưa thể tin cậy.
3. **Thông báo và đối soát.** Gửi thông báo ngắn cho người bị ảnh hưởng, hướng dẫn giữ mã đơn, tạm dừng thử lại và nêu đầu mối hỗ trợ. Kiểm tra khoản trả trễ, yêu cầu cổng phát lại nếu được phép, đối chiếu từng mã với tiền và quyền. Tránh hoàn lần hai hoặc tự cấp gói. Theo dõi đến khi có kết quả của cả hai sổ và sao kê.
4. **Trở lại thử trên hạ tầng riêng.** Đặt cấu hình [Sandbox](momo-sandbox.md#sandbox) với DB và URL thử riêng. Nếu cần gỡ phiên bản phần mềm, chọn bản tương thích schema hiện hành và còn nhận được IPN thật. Chuyển trực tiếp tiến trình phục vụ IPN thật sang sandbox sẽ làm mất khả năng xác thực đúng cổng và ẩn các đơn thật khỏi bộ lọc. Nếu chỉ có một hệ thống, tiếp tục đóng mua và duy trì xử lý đơn thật tới khi MoMo xác nhận đã tất toán các khoản còn lại. Chỉ sau đó mới tắt cờ cho phép nếu cần dừng toàn bộ.
5. **Mở lại có phê duyệt.** Xác định nguyên nhân, kiểm thử hồi quy ngoại tuyến và Sandbox, đối chiếu hồ sơ còn mở, xác nhận lại sức khỏe và người trực. Cần có phê duyệt mới trước một giao dịch giới hạn tiếp theo. Ghi rõ ai quyết định, mốc giờ, phạm vi và kết quả.

## 8. Xoay khóa và bàn giao

- [ ] Thực hiện theo [quy trình xoay khóa](momo-adapter.md#xoay-khóa). Mỗi tiến trình chỉ nhận một bộ khóa. Thống nhất với MoMo cách xử lý IPN trễ ký bằng khóa cũ trước giờ đổi. Lưu **phiên bản** và thời điểm đổi trong nhật ký vận hành. Xác nhận khóa mới hoạt động trên mọi bản sao, xác minh giao dịch trước và sau, thu hồi bộ cũ.
- [ ] Nếu có dấu hiệu rò rỉ, khóa tại MoMo, giới hạn truy cập kho bí mật và giám sát, bảo toàn chứng cứ đã che, xác định giai đoạn có thể bị ảnh hưởng. Kiểm tra cả các IPN đã chấp nhận và đơn hoàn trong khoảng đó. Pháp chế phụ trách đánh giá nghĩa vụ thông báo, thời hạn và bên nhận.
- [ ] Đã duyệt sổ thu, tiền về, sổ hoàn, quyền gói và tài liệu khách hàng. Đã chuyển giao lịch theo dõi cho kinh doanh, vận hành, kế toán và hỗ trợ.

## Biên bản quyết định

| Mã đợt | Kênh được phép | Kết quả | Người duyệt và thời điểm | Bằng chứng UAT, sự cố còn mở, hạn rà lại |
|---|---|---|---|---|
| … | … | Giữ đóng / Cho phép thử thật giới hạn / Mở bán có kiểm soát / Tạm dừng | … | … |

Hướng dẫn này không tự thay đổi cấu hình hoặc phát sinh yêu cầu thu tiền. Hãy xem lại tài liệu và thỏa thuận MoMo hiện hành khi điều khoản, tên miền, API, phiên bản ứng dụng hoặc chính sách của kho ứng dụng thay đổi.
