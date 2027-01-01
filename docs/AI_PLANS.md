# Nền móng quản trị và đo lường AI

Revision Alembic `0045` thêm vai trò `user` và `admin`, cờ `ai_locked`, dữ liệu đo lường và nhật ký thao tác quản trị. Revision `0046` thêm gói, phiên bản, gán gói và ghi đè hạn mức. Tài khoản chưa có gán hiệu lực tự dùng gói `default` phiên bản 1, cho phép mọi tính năng trong danh mục và để trống các hạn mức. Các bảng từ revision `0044` và endpoint `/api/ai-plans/me` tiếp tục phục vụ dữ liệu cũ. Revision `0047` bổ sung giữ chỗ và đối chiếu token ở máy chủ.

## Gói, phiên bản và lịch hiệu lực

- Phiên bản nháp có thể sửa hoặc sao chép bằng `copy_from`. Khi sửa cấu hình, các trường được gửi sẽ thay giá trị tương ứng, kể cả danh sách hoặc bản đồ mô hình của trường đó. Bản đã đặt lịch được đóng chỉnh sửa. Khi bản được kích hoạt, cấu hình và ghi chú được khóa ở cả API và cơ sở dữ liệu. Mỗi gói có tối đa một bản hoạt động. Có thể kích hoạt lại bản đã từng hoạt động để hoàn tác.
- Gán gói dùng ID tài khoản, thời điểm bắt đầu và thời điểm kết thúc nếu cần. API nhận thời điểm ISO 8601 có múi giờ. Gán bắt đầu muộn hơn được ưu tiên. Nếu trùng thời điểm, gán tạo sau thắng. Khi gán hết hạn hoặc không còn khả dụng, bộ phân giải thử gán còn hiệu lực khác rồi dùng gói mặc định.
- Gán có `pinned_version` tiếp tục dùng bản đó khi một bản mới thay thế nó. Tác vụ **ngừng dùng** bản đã ghim sẽ vô hiệu hóa các gán trỏ tới bản đó cho đến khi bản được kích hoạt lại. Chỉ gói bật và có bản hoạt động mới đặt làm mặc định được.
- Lịch có hiệu lực theo thời điểm đã định. Luồng nền cập nhật trạng thái và ghi nhật ký. Truy vấn gói hiệu lực nhận biết lịch đã đến hạn ngay cả khi luồng nền chưa cập nhật trạng thái. Nếu mô hình đã bị gỡ khỏi cấu hình hệ thống, lịch bị từ chối và phiên bản đang hoạt động tiếp tục được dùng. Số người dùng trên danh sách gói tính theo chính sách hiệu lực của tài khoản đang hoạt động.
- Cấu hình phiên bản gồm danh sách tính năng, mô hình theo tính năng, token tối đa mỗi yêu cầu, độ dài ngữ cảnh, token ngày/tháng, lượt/phút và cách xử lý nếu thiếu hạn mức hoặc yêu cầu quá dài. Hạn mức nhận số nguyên dương hoặc `null` để bỏ giới hạn. Ghi đè còn hiệu lực thay từng hạn mức trên tài khoản. Mô hình bổ sung phải được khai báo trong `AI_PACKAGE_OLLAMA_MODELS` hoặc `AI_PACKAGE_OPENAI_MODELS` dưới dạng danh sách phân tách bằng dấu phẩy. API kiểm tra tên theo cấu hình, không gọi dịch vụ để xác nhận mô hình đã tải.
- Ở `/api/ai-plans/effective`, người dùng đã xác thực xem gói, phiên bản, tính năng được phép, hạn mức sau ghi đè, mức dùng hôm nay/tháng này, thời điểm làm mới và chế độ thực thi. `usage` giữ số đo cũ. `quota_usage` báo số đang tính vào hạn mức, kể cả phần giữ chỗ đang chờ.

### API quản trị gói

Các đường dẫn dưới đây dùng tiền tố `/api/admin/ai` và token admin. Các lệnh thay đổi chính sách đang hoặc sẽ có hiệu lực yêu cầu JSON `"confirm": true`. Các tuyến gói dùng cùng giới hạn đọc/yêu cầu quản trị hiện có.

| Phương thức | Đường dẫn | Thao tác |
| --- | --- | --- |
| GET, POST | `/packages` | Liệt kê hoặc tạo gói |
| PATCH | `/packages/{code}` | Đổi tên, mô tả, bật hoặc tắt gói |
| PUT | `/packages/{code}/default` | Đặt gói mặc định |
| GET, POST | `/packages/{code}/versions` | Liệt kê hoặc tạo bản nháp |
| PATCH | `/packages/{code}/versions/{number}` | Chỉnh bản nháp chưa đặt lịch |
| POST | `/packages/{code}/versions/{number}/activate` | Kích hoạt, đặt lịch qua `effective_at`, hoặc hoàn tác bằng bản cũ |
| POST | `/packages/{code}/versions/{number}/retire` | Ngừng dùng phiên bản |
| GET | `/packages/{code}/compare?left=1&right=2` | So sánh cấu hình và ghi chú từng trường |
| POST | `/package-assignments` | Gán cho tối đa 200 tài khoản trong một giao dịch |
| PUT, POST | `/users/{id}/ai-overrides/{kind}`, `/users/{id}/ai-overrides/{kind}/remove` | Đặt hoặc gỡ ghi đè có lý do |
| PUT | `/users/{id}/ai-lock` | Đặt hoặc gỡ cờ khóa, có lý do |

## Thực thi hạn mức ở máy chủ

Đặt `AI_QUOTA_MODE` nhất quán trên các tiến trình backend.

| Giá trị | Hành vi |
| --- | --- |
| `off` | Giữ cách gọi cũ và tiếp tục ghi mức dùng. |
| `observe` (mặc định) | Kiểm tra hạn mức và ghi mã vi phạm. Gọi mô hình với cấu hình cũ. |
| `enforce` | Áp dụng cờ khóa, quyền tính năng, hạn mức token, số lượt gọi và mô hình của gói. |

Mỗi lượt gọi giữ chỗ theo tài khoản trong cơ sở dữ liệu. PostgreSQL khóa hàng tài khoản và SQLite khóa ghi trước khi đọc mức dùng. Giao dịch kết thúc trước khi gọi mô hình. Số lượt/phút dùng cửa sổ trượt 60 giây. Ngày và tháng làm mới lúc 00:00 theo `APP_TIMEZONE`. Lượt gọi qua mốc làm mới vẫn tính theo ngày đã giữ chỗ.

Cổng tính ngân sách từ số byte UTF-8, chi phí định dạng và trần đầu ra. Chế độ cắt giữ chỉ dẫn hệ thống và rút ngắn đầu vào người dùng hoặc giảm trần đầu ra. Âm thanh vượt ngân sách bị từ chối để tránh cắt lời. Khi nhà cung cấp trả số token, hệ thống thay phần tương ứng bằng số thật. Khi thiếu số liệu hoặc quá thời gian, phần chưa xác định giữ mức dự phòng. Nếu số thật lớn hơn phần dự phòng, lượt tiếp theo tính theo số thật. Tìm kiếm dùng mô hình embedding của chỉ mục hiện tại để các vector vẫn so sánh được. Dịch từ điển chỉ dùng Ollama. Quản trị viên cần lưu ý rằng cấu hình một nhà cung cấp khác có thể thay đổi nơi xử lý dữ liệu của tính năng.

Khi yêu cầu bị từ chối, API trả `detail.code`, `package`, `limit`, `used` và `reset_at`. Dùng 403 cho cờ khóa và quyền tính năng, 429 cho hạn mức, 422 cho yêu cầu quá dài và 503 khi chính sách hoặc mô hình chưa sẵn sàng. Kết quả dự phòng mang header `X-AI-Fallback`. Web và Expo hiển thị thông báo tiếng Việt hoặc tiếng Anh với liên kết đến mức dùng trong Cài đặt. Tác vụ hệ thống vẫn được ghi ở cổng AI và nằm ngoài hạn mức cá nhân.

Revision `0047` khởi tạo mức dùng tháng hiện tại từ bảng tổng hợp đúng một lần. Nhật ký hạn mức lưu mã tính năng, thời điểm, số token giữ chỗ và số token tính hạn mức, trạng thái và mã vi phạm. Nhật ký không chứa câu hỏi, câu trả lời hay bí mật. Bản xuất dữ liệu cá nhân gồm dữ liệu hạn mức theo tài khoản. Xóa tài khoản xóa các bản ghi liên quan. Tác vụ định kỳ dọn bản ghi quá 62 ngày.

### Triển khai theo nấc

1. Kiểm tra và sao lưu cơ sở dữ liệu. Dừng tiến trình cũ hoặc tạm ngưng các lượt gọi AI khi chuyển revision để bảng tổng hợp được chốt trước khi khởi tạo.
2. Chạy `alembic upgrade head` đến `0047`. Khởi động các tiến trình với `AI_QUOTA_MODE=observe`. Kiểm tra gói mặc định, mã vi phạm, chênh lệch giữa giữ chỗ và số đo, cùng các đường dự phòng.
3. Kiểm tra gói đã gán và số dùng trên web/Expo với tài khoản thử. Bật `enforce` đồng nhất khi đạt yêu cầu. Có thể trở về `observe` để dừng chặn và giữ lịch sử mức dùng.

## Triển khai với nhà cung cấp trả phí

Revision `0048` thêm chi phí ước tính vào lượt gọi và tổng hợp, ngân sách tháng dùng chung, công tắc khẩn cấp và giới hạn xác thực. Giá trị mặc định tiếp tục dùng Ollama. Cổng dùng `httpx` sẵn có. SDK OpenAI và tokenizer tùy chọn không cần cài. Ollama dùng `OLLAMA_MODEL` và `OLLAMA_EMBEDDING_MODEL`; đổi mô hình embedding cần lập lại chỉ mục trước khi trộn dữ liệu cũ và mới.

| Lựa chọn để đánh giá | URL tương thích Chat Completions | Điểm cần thử với SenpaiAI |
| --- | --- | --- |
| Groq | `https://api.groq.com/openai/v1` | Mong muốn độ trễ thấp. Kiểm tra chế độ JSON và giới hạn của từng mô hình. [Tài liệu Groq](https://console.groq.com/docs/openai) |
| Together AI | `https://api.together.ai/v1` | Có thể đối chiếu các mô hình nhiều mức giá trên cùng giao thức. Kiểm tra chất lượng tiếng Nhật, tiếng Việt và đầu ra có cấu trúc. [Tài liệu Together AI](https://docs.together.ai/docs/inference/sdk-integrations) |
| DeepSeek | `https://api.deepseek.com` | Kiểm tra mã mô hình hiện hành, chế độ JSON và nơi xử lý dữ liệu. [Tài liệu DeepSeek](https://api-docs.deepseek.com/) |

Có thể chạy cùng bộ lời nhắc tiếng Nhật và tiếng Việt trên Groq và Together AI để so độ trễ, chất lượng và chi phí, rồi kiểm tra điều khoản lưu giữ trước khi chọn. Không có nhà cung cấp nào trong ba lựa chọn được bật mặc định.

1. Áp `alembic upgrade head` đến `0048` trước khi mở dịch vụ. Đặt `APP_ENVIRONMENT=production` và cấp `SECRET_KEY` riêng cho môi trường đó. Kiểm tra cảnh báo lúc khởi động. Giữ khóa API riêng cho phát triển, thử nghiệm và sản xuất. Tiêm khóa qua secret manager vào biến môi trường tiến trình `OPENAI_API_KEY` hoặc `COMPATIBLE_AI_API_KEY`. Đừng đưa khóa vào cấu hình gói, URL hay mã phía máy khách.
2. Chọn `LLM_PROVIDER=ollama|openai|compatible` và khai báo `OPENAI_MODEL` hoặc `COMPATIBLE_AI_BASE_URL` / `COMPATIBLE_AI_MODEL` tương ứng. Với từng gói, dùng `models_by_feature` hoặc `models_by_task` với `simple` và `complex`. Máy chủ chọn tác vụ phức tạp khi đầu vào vượt ngưỡng hoặc tính năng sinh bài. Khai báo mô hình phụ trong danh sách cho phép. Mô hình dùng tham số `max_completion_tokens` có thể khai báo theo khóa dạng `provider:model` trong `AI_EXTERNAL_COMPLETION_TOKEN_MODELS`. `AI_FALLBACK_MODELS` nhận danh sách `provider:model` theo tính năng. `AI_EXTERNAL_FEATURES` mặc định rỗng. Chỉ mở các tính năng đã duyệt để gửi ra ngoài.
3. Điền giá thực tế theo biểu phí tài khoản vào `app/data/ai_prices.json` hoặc tệp chỉ định bởi `AI_PRICES_FILE`. Mỗi khóa `provider:model` có `input_usd_per_million` và `output_usd_per_million`. Cập nhật `updated_on` vào ngày kiểm tra. Giá mẫu trong kho chỉ minh họa cách khai báo và chưa gán cho gói. [Bảng giá theo mô hình của OpenAI](https://developers.openai.com/api/docs/models/gpt-6.1-terra)
4. Đặt `AI_MONTHLY_BUDGET_MICROUSD` và `AI_BUDGET_ALERT_PERCENT`. Một USD bằng 1.000.000 đơn vị. Mỗi lần gửi tới nhà cung cấp giữ chỗ theo số token dự phòng, rồi đối chiếu theo số thật nếu có. Khi thời gian chờ hết hoặc lần gửi có thể đã được tính phí, ngân sách giữ ước tính dự phòng. Số này không đối soát chiết khấu, thuế hay hóa đơn. Không gửi lượt trả phí khi mô hình thiếu giá. Các lần thử và dự phòng dùng chung ngân sách trên mọi tiến trình.

API admin `GET /api/admin/ai/overview` và chi tiết sử dụng trả `estimated_cost_microusd` cùng số lượt có giá và tỷ lệ cache. `GET /api/admin/ai/operations` trả mốc ngân sách đã đạt và cảnh báo tài khoản vượt `AI_ABUSE_TOKENS_PER_HOUR` trong giờ vừa qua. Cảnh báo hiển thị qua API admin. `PUT /api/admin/ai/operations/emergency` nhận `{"confirm":true,"disabled":true,"disabled_features":[]}` để tắt toàn bộ, hoặc đặt `disabled:false` và liệt kê tính năng cần tắt. Thay đổi có hiệu lực từ lượt tiếp theo và ghi vào nhật ký admin. Lượt đã gửi đi sẽ được đối chiếu như bình thường.

Cổng tôn trọng `Retry-After` và dùng giãn cách tăng dần cho 429 và lỗi máy chủ tạm thời khi lệnh có thể lặp an toàn. Lỗi quá thời gian hoặc lỗi vận chuyển không rõ nhà cung cấp đã nhận sẽ kết thúc lượt. Ngắt mạch chạy theo từng tiến trình. Chế độ sản xuất yêu cầu khai báo ngân sách tháng trước khi gửi lượt trả phí. Giới hạn kích thước được kiểm tra ở lớp thân JSON và trước khi gọi mô hình. Đăng ký và đăng nhập giới hạn riêng theo địa chỉ kết nối và tài khoản đã chuẩn hóa. Chỉ cấu hình chuyển tiếp IP qua proxy được tin cậy. Tài khoản mới có hạn mức ngày tối đa 5.000 token trong hai ngày đầu khi bật `enforce`. Hiện chưa xác minh email. Khi triển khai xác minh, có thể dùng liên kết một lần có hạn dùng và giữ mức thấp đến lúc xác minh xong.

Dữ liệu tài khoản đi qua lọc định danh trước khi gửi. Payload không có ID, email, tên đăng nhập hoặc thông tin phiên dưới dạng trường API. Dữ liệu phỏng vấn/CV, dịch từ điển và tài liệu riêng dùng luồng cục bộ. Bộ lọc nhận dạng các mẫu như email, số điện thoại và tên tài khoản đã biết, nên người dùng vẫn được nhắc tránh nhập thông tin cá nhân hoặc bí mật. Cache trong bộ nhớ chỉ dành cho mục từ công khai đã đánh dấu và bài nghe từ tài liệu hệ thống không kèm chủ đề tự nhập; không lưu prompt hay phản hồi trong nhật ký. Thời hạn mặc định 5 phút.

## Hướng dẫn dùng trang quản trị web

Áp revision `0049` trước khi triển khai web. Mở `/admin/login` và đăng nhập bằng `admin@senpai.com`. Tài khoản này chỉ dùng cho khu quản trị và không nằm trong danh sách hay số lượng tài khoản học tập. Khi mở thẳng `/admin/ai` mà chưa có phiên quản trị, web sẽ chuyển sang trang đăng nhập riêng. Chọn **Đăng xuất quản trị** để thu hồi phiên và trở về trang đăng nhập quản trị.

- **Tổng quan** tính token hôm nay và tháng này theo múi giờ ứng dụng. Khoảng ngày đã chọn điều khiển số lượt, tỷ lệ lỗi, độ trễ, biểu đồ và danh sách dùng nhiều.
- **Người dùng** cho phép tìm theo tên hoặc email và lọc theo vai trò/trạng thái. Chi tiết chỉ hiển thị số liệu sử dụng. Khi gán gói, nhập số phiên bản nếu muốn cố định vào một bản hoặc để trống để theo bản hoạt động. Ghi đè phải có lý do và có thể hết hạn. Quyền quản trị web dành riêng cho `admin@senpai.com` và không cấp thêm từ màn hình này.
- **Gói AI** hỗ trợ tạo hoặc sao chép bản nháp và so sánh theo số phiên bản. Hộp xác nhận hiển thị số tài khoản đang hoạt động dự kiến sẽ đổi phiên bản. Số thực tế có thể thay đổi nếu gán gói hoặc trạng thái tài khoản thay đổi sau lúc xem trước. Hoàn tác bằng cách khôi phục một bản đã từng hoạt động.
- **Cài đặt hệ thống** điều khiển gói mặc định, chế độ hạn mức và công tắc khẩn cấp. Chế độ đã lưu trong cơ sở dữ liệu ưu tiên hơn `AI_QUOTA_MODE` trong môi trường. Thay đổi có hiệu lực từ lượt tiếp theo. Ngân sách hệ thống và công tắc khẩn cấp vẫn áp dụng ở mọi chế độ.
- **Nhật ký quản trị** lọc theo ID người thực hiện và hành động. Mở từng dòng để xem giá trị trước và sau. Biểu mẫu lịch kích hoạt, gán gói và ghi đè ghi rõ múi giờ ứng dụng.

## Xem gói AI và mức dùng

Trên web, vào **Cài đặt → Gói AI và mức dùng**. Trên Expo, chọn mục cùng tên trong Cài đặt để mở màn hình riêng. Mục này hiển thị gói và phiên bản hiệu lực, token đã dùng hôm nay và tháng này, mốc làm mới theo múi giờ ứng dụng và các tính năng AI trong gói.

Khi chế độ thực thi đang bật, máy chủ báo sắp hết hạn mức từ 80% và báo hết khi số token đã dùng chạm trần. Một yêu cầu dài vẫn có thể vượt số token còn lại trước khi chạm 100%. Trong trường hợp này, thông báo nói rõ yêu cầu cần thêm token và dẫn đến trang mức dùng. Khi chế độ tắt hoặc chỉ ghi nhận, người dùng vẫn xem được số liệu. Các cảnh báo gần hết chỉ áp dụng khi hạn mức đang được thực thi.

Để kiểm tra trước khi triển khai, dùng một tài khoản thường có hạn mức nhỏ và một tài khoản admin có gói khác. So số liệu và mốc làm mới giữa hai ứng dụng, kiểm tra cảnh báo ở trò chuyện hoặc tính năng AI, rồi kiểm tra kết quả dự phòng nếu gói cho phép. API `GET /api/ai-plans/effective` chỉ trả dữ liệu của tài khoản đăng nhập.

## Kiểm kê điểm gọi

| Tính năng | Điểm gọi | Chọn provider và mô hình |
| --- | --- | --- |
| Chat và dự đoán JLPT cho câu trả lời khi dùng OpenAI | `chat.py`, `llm_service.py`, `chat_budget.py` | `LLM_PROVIDER` chọn Ollama với `OLLAMA_MODEL` hoặc OpenAI với `gpt-3.5-turbo` |
| Giọng nói hội thoại, góp ý, tổng kết | `voice.py`, `llm_service.py` | Cùng cấu hình sinh văn bản. Router giọng nói hiện chưa được ứng dụng chính gắn. |
| Nhận dạng tiếng nói | `stt_service.py` | Whisper với `WHISPER_MODEL_SIZE`, ước lượng đầu ra theo bản chép lời |
| Phân tích và dịch câu, dự đoán cấp độ, gợi ý học | `analysis.py`, `grammar_pipeline.py`, `llm_service.py`, `ollama_service.py` | Chạy dữ liệu cục bộ khi có, gọi provider đã cấu hình ở nhánh sinh văn bản |
| Sinh câu hỏi từ quy tắc và thư viện, tạo bản nháp bài nghe | `grammar_practice_service.py`, `listening_from_library.py` | Cùng cấu hình sinh văn bản. VOICEVOX tổng hợp âm thanh, ngoài phạm vi token mô hình ngôn ngữ. |
| Phỏng vấn thực tập | `internship_service.py`, `interview_evaluator.py` | Phản hồi và chấm theo prompt chung dùng `LLM_PROVIDER`. Bộ phân loại câu trả lời gọi trực tiếp `OLLAMA_MODEL`. |
| Dịch từ điển, xác thực từ Shiritori khi bật AI | `dictionary_service.py`, `shiritori_model_check.py` | Gọi trực tiếp Ollama với `OLLAMA_MODEL` |
| Tìm kiếm và lập chỉ mục chat, thư viện, CV, dữ liệu hệ thống | `vector_db.py`, `data_setup.py`, các CLI lập chỉ mục | Ollama `nomic-embed-text`, giữ nguyên đường embedding cũ |
| Đo ngữ cảnh, đánh giá chat, dịch tài sản ngữ pháp offline | `profile_chat_context.py`, `evaluate_chat_quality.py`, `build_grammar_vi.py` | Mô hình Ollama đã cài được chọn cho các phép đo, Marian/CTranslate2 dùng mô hình cục bộ `Helsinki-NLP/opus-mt-en-vi` |

Chat/sinh văn bản của Ollama đọc `prompt_eval_count` và `eval_count`. OpenAI đọc `prompt_tokens` và `completion_tokens` từ metadata LangChain. Đường Ollama embedding cũ có thể thiếu số đầu vào và không có đầu ra văn bản. [Ollama chat](https://docs.ollama.com/api/chat) · [Ollama embeddings](https://docs.ollama.com/api/embed) · [OpenAI](https://developers.openai.com/api/reference/resources/chat)

Từ điển giữ giới hạn mặc định 5 lượt/phút/tài khoản với bộ đếm chung trong cơ sở dữ liệu, kể cả khi `AI_QUOTA_MODE=off`. Chốt cho mỗi từ vẫn dùng cửa sổ mặc định 60 giây. Từ đã dịch được lấy từ cache trước khi tính lượt.

## Cấp admin đầu tiên

Áp dụng `alembic upgrade head` theo quy trình triển khai. Vì đăng ký hiện chưa xác minh quyền sở hữu email, người vận hành phải đối chiếu tài khoản thật trước khi chạy lệnh trên máy chủ.

```bash
python scripts/promote_admin.py --email admin@senpai.com --confirm-ownership
```

`AI_ADMIN_EMAILS` mặc định rỗng. Nếu dùng `--from-env`, giá trị được phép cấp quyền là `admin@senpai.com`. Khởi động, đăng ký và đăng nhập không tự cấp quyền. Lượt thay đổi vai trò và cờ khóa được ghi cùng giao dịch. Dịch vụ bảo vệ tài khoản quản trị này khỏi hạ quyền, khóa AI hoặc xóa khi đang hoạt động.

## Dữ liệu và API

Cổng `AiGateway` bao quanh mỗi lời gọi mô hình và chuyển thông tin đo lường qua hàng đợi sang luồng ghi nền. API quản trị đọc tổng hợp theo ngày và bản ghi chi tiết còn thời hạn lưu giữ.

- Cổng ghi thời điểm, tài khoản hoặc tác nhân hệ thống, tính năng, provider, mô hình, số token, độ trễ và loại lỗi cố định. Khi thiếu số token, cổng ước lượng phần thiếu theo số ký tự chia bốn, làm tròn lên. Các số do provider trả vẫn được giữ. Nhật ký không chứa prompt, câu trả lời, âm thanh, địa chỉ email, khóa API hay thông báo lỗi gốc.
- Hàng đợi nền ghi chi tiết và tổng hợp cùng giao dịch. Khi DB lỗi, tiến trình dừng đột ngột hoặc hàng đợi đầy, có thể thiếu số liệu. Ngày tính theo `APP_TIMEZONE`. Chi tiết giữ khoảng 90 ngày và tổng hợp khoảng 730 ngày. Trung vị chỉ tính từ chi tiết còn giữ. Xóa tài khoản xóa dữ liệu sử dụng cá nhân và gỡ liên kết định danh trong nhật ký quản trị.
- Các tuyến GET dưới `/api/admin/ai` gồm `/overview`, `/users`, `/users/{id}/usage` và `/usage.csv`. Báo cáo hỗ trợ lọc ngày, tính năng, provider và mô hình. CSV xuất tổng hợp theo ngày và có tối đa 366 ngày mỗi yêu cầu. Danh sách tài khoản che email. Giới hạn đọc mặc định 60 yêu cầu/phút/admin, dùng chung giữa các tiến trình.

## Báo cáo dòng lệnh

Chạy từ thư mục `backend` khi máy chủ đã áp dụng revision `0045`. Dùng token truy cập còn hạn của một tài khoản admin SenpaiAI. CLI hỏi token bằng lời nhắc ẩn. Khi chạy tự động, truyền biến `AI_REPORT_TOKEN` từ kho bí mật của công cụ vận hành. Địa chỉ từ xa phải dùng HTTPS.

```bash
python scripts/report_ai_usage.py --base-url https://senpai.example.org
python scripts/report_ai_usage.py --base-url https://senpai.example.org --start 2026-12-01 --end 2026-12-15 --provider ollama --format csv --output ai-usage.csv
```

Mặc định CLI in tổng quan và các nhóm sử dụng nhiều nhất trong 30 ngày đến ngày hiện tại theo `APP_TIMEZONE`. Dùng `--feature`, `--provider` và `--model` để lọc khớp chính xác. `--format json` trả dữ liệu tổng quan của API. `--format csv` xuất toàn bộ nhóm theo ngày trong khoảng đã chọn, gồm ID tài khoản hoặc tác nhân hệ thống, số lượt và token. `--output` chỉ tạo tệp mới. Giữ báo cáo CSV và JSON trong vùng lưu trữ dành cho người có quyền quản trị vì chúng có thể chứa ID tài khoản và thông tin mức sử dụng.
## Đơn và kỳ gói AI · Phần A

**Chỉ thử nghiệm, không thu tiền thật.** Áp dụng Alembic `0050` sau `0049` trên bản sao dữ liệu trước khi triển khai. Phiên bản và quyền gán trước đây được giữ nguyên. Gói cũ mặc định chưa mở bán. Không dùng biến môi trường của production cho sandbox.

### Giá và quyền lợi

Admin dùng API tạo bản nháp hiện có, thêm đối tượng `offer`. Ví dụ cho một gói đã tạo:

```json
{
  "offer": {
    "request_key": "trial-basic-2026-01",
    "price_vnd": 50000,
    "term_count": 1,
    "term_unit": "month",
    "tier": 1,
    "display_name": "Cơ bản",
    "benefits": "Luyện hội thoại và ngữ pháp",
    "confirm": true,
    "reason": "Thử nghiệm giá tháng cho gói cơ bản"
  }
}
```

Giá là số nguyên đồng, thời hạn là ngày hoặc tháng lịch. Ví dụ mua một tháng ngày 31/1 thì hết kỳ vào ngày cuối tháng 2, cùng giờ UTC. Máy chủ lấy hạn mức và quyền từ cấu hình của phiên bản. Tạo phiên bản mới khi đổi giá. Khi kích hoạt bản bán, gửi `confirm=true` và lý do. Gói mặc định phải miễn phí. Đơn đã tạo giữ nguyên giá và điều khoản đến hạn thanh toán. Người đã mua được ghim phiên bản dù ngừng bán. Gia hạn thủ công mua phiên bản đang bán. Không tự trích tiền.

### Luồng

```mermaid
flowchart TD
    A[Người dùng chọn phiên bản] --> B[Kiểm tra chủ tài khoản, gói, giá, hạn và khóa chống trùng]
    B --> C{Giá bằng 0?}
    C -->|Có| G[Cấp quyền và ghi sự kiện trong một giao dịch]
    C -->|Không| D[Đơn chờ và chuyển đến cổng thử]
    D --> E[Thông báo máy chủ IPN]
    D --> R[Trang quay lại chỉ hiển thị]
    E --> F{Chữ ký, mã giao dịch, tiền, hạn và trạng thái hợp lệ?}
    F -->|Có| G
    F -->|Tiền đến muộn| H[Giữ giao dịch và đánh dấu cần đối soát]
    F -->|Lặp hoặc sai| I[Ghi sự kiện, giữ nguyên quyền]
    G --> J[Đăng ký, gán phiên bản, nhật ký và thông báo]
```

Trình duyệt có thể tự tạo hoặc phát lại URL quay về. Chỉ IPN đã xác thực mới được xác nhận một đơn có thu phí. Trong một giao dịch, máy chủ khóa thay đổi tài khoản và đơn, so sánh số tiền, VND và nhà cung cấp, kiểm tra mã giao dịch duy nhất rồi ghi nhận thanh toán và cấp gói. Chỉ xác nhận IPN sau khi commit. Ràng buộc duy nhất theo đơn ngăn cấp hai kỳ. Cùng khóa yêu cầu trả lại đơn cũ. Khóa khác với cùng gói và phiên bản đang chờ dùng lại đơn. Nếu phiên bản đã đổi, cần hủy đơn cũ hoặc chờ hết hạn. Thông báo hợp lệ đến muộn được lưu trong hồ sơ tài chính với cờ đối soát. Khi đối soát phải kiểm tra trạng thái tại cổng trước khi quyết định hoàn tiền. Truy vấn trạng thái không cấp gói.

Khi cùng gói, nối thêm kỳ sau phần thời gian còn lại. Bậc `tier` cao hơn bắt đầu ngay, dời phần chưa dùng của các kỳ thấp hơn ra sau. Bậc thấp hơn hoặc ngang bậc khác mã chờ hết kỳ cao hơn hoặc ngang bậc. Không quy đổi ra tiền. Khoảng ân hạn chỉ áp dụng khi chưa có kỳ mới. Quyền hết hiệu lực theo mốc thời gian ngay cả khi tác vụ định kỳ chậm. Nếu không còn gán riêng còn hiệu lực thì trở về gói mặc định. Gán thủ công có nguồn `admin`, không có đơn. Tác vụ chạy mỗi phút, hết hạn đơn, nhắc trước 7 ngày và 1 ngày, đánh dấu hết kỳ và đưa yêu cầu hoàn chưa rõ kết quả vào diện cần đối soát.

Hoàn thử qua `POST /api/admin/ai/orders/{code}/refunds` cần phiên quản trị, số đồng `amount`, `reason`, `confirm=true` và `request_key` riêng. Lưu yêu cầu trước khi gọi cổng. Không tự gửi lại nếu mất phản hồi. Hoàn một phần giữ quyền. Khi tổng hoàn bằng giá trị đơn, dừng đúng kỳ tương ứng và đẩy các kỳ chờ tiếp theo lên sớm. Nhật ký giữ trạng thái trước, sau và lý do. Không nhập dữ liệu cá nhân hoặc thông tin thẻ vào lý do. Xóa tài khoản gỡ liên kết người dùng, giữ sổ tài chính. Bản xuất cá nhân chỉ chứa dữ liệu thuộc tài khoản đó.

### Chạy thử và đối soát

- Mặc định `PAYMENT_SANDBOX=true`, `PAYMENT_PROVIDER=mock`. Đặt `PAYMENT_MOCK_SECRET` trong môi trường khi chạy nhiều tiến trình. Thiếu khóa thì máy phát triển dùng khóa tạm trong bộ nhớ. Mở đường dẫn giả lập do dịch vụ tạo đơn trả về và chọn kết quả. Không chia sẻ liên kết mô phỏng. Chế độ production chặn cổng giả lập. Tắt cờ sandbox sẽ khóa cổng.
- `PAYMENT_TTL_MINUTES=30`, `PAYMENT_ORDERS_PER_MINUTE=5`, `SUBSCRIPTION_GRACE_HOURS=0`. Dùng hàm `create_order` và `cancel_order` trong giao dịch của bên gọi. Chỉ truyền ID đã xác thực. Khi thử, dùng DB tách biệt, chạy `python -m pytest tests/test_ai_billing.py` trong backend.
- Với `PAYMENT_PROVIDER=vnpay`, dùng mã thử `VNPAY_TMN_CODE`, IP máy chủ `VNPAY_SERVER_IP`, `VNPAY_RETURN_URL=https://<host>/api/payments/return`, đăng ký IPN `https://<host>/api/payments/vnpay/ipn`. Cấp `VNPAY_HASH_SECRET` riêng qua môi trường của tiến trình. Tắt ghi query string ở reverse proxy cho IPN và trang trả về. Dùng sandbox 2.1.0 và HMAC-SHA512. Số tiền trên dây bằng số đồng nhân 100. Tài liệu chính thức [PAY và IPN](https://sandbox.vnpayment.vn/apis/docs/thanh-toan-pay/pay.html) và [querydr, refund](https://sandbox.vnpayment.vn/apis/docs/truy-van-hoan-tien/querydr%26refund.html).
- Trước khi nhận tiền thật cần xác định pháp nhân và đăng ký kinh doanh phù hợp, ký hợp đồng cổng, thống nhất hóa đơn và thuế, chính sách hoàn tiền và thời hạn giữ hồ sơ. Kiểm tra quy định cửa hàng ứng dụng, chạy đối soát sandbox đầu cuối, thử sao lưu và phục hồi, kiểm tra tải trên PostgreSQL và quy trình xử lý giao dịch muộn. Bản này chỉ có bộ điều hợp thử nghiệm.

## API đơn hàng và báo cáo thử nghiệm · Phần B

Chạy Alembic đến `0051` trước khi sử dụng. Bản này thêm mốc xác nhận hoàn tiền. Với dữ liệu cũ, đối chiếu các khoản hoàn thành công với sự kiện hoàn thành của từng đơn. Nếu số lượng không khớp thì để trống mốc này để đối soát. Không lấy ngày tạo yêu cầu thay thế.

### Tài khoản học tập

Dùng phiên học tập hiện hành trong tiêu đề Authorization. Máy chủ xác định tài khoản từ phiên. Trả về `sandbox: true` và tiền nguyên đồng. Phía ứng dụng cần hiện nhãn thử nghiệm ở mọi bước.

| Phương thức và đường dẫn | Kết quả |
| --- | --- |
| GET `/api/payments/packages` | Gói được mở bán, phiên bản, giá, thời hạn, bậc và mô tả quyền lợi |
| POST `/api/payments/orders` | Tạo đơn hoặc lấy lại đơn đang chờ, trả mã, hạn chờ và đường dẫn thử |
| GET `/api/payments/orders` | Danh sách đơn của người đăng nhập, mới nhất trước |
| GET `/api/payments/orders/{code}` | Trạng thái, số tiền hoàn, kỳ gói tương ứng |
| POST `/api/payments/orders/{code}/cancel` | Hủy đơn đang chờ sau khi xác nhận và nhập lý do |
| GET `/api/payments/subscription` | Gói hiệu lực, ngày kết thúc, ân hạn và tối đa 10 kỳ sắp tới |

Gửi `{"package_code":"basic","version":2}` kèm tiêu đề `Idempotency-Key` hoặc trường `request_key` trong JSON. Dùng khóa từ 8 đến 64 chữ cái ASCII, số, gạch nối hoặc gạch dưới. Dùng lại khóa cho lần gửi lại của cùng ý định mua. Yêu cầu giá, thời hạn hoặc ID tài khoản do máy khách cung cấp bị từ chối. Mã 409 khi phiên bản đã đổi cần tải lại danh mục. Đơn miễn phí trả ngay kết quả cấp gói. Với đơn trả phí, mở `redirect` từ kết quả tạo đơn, sau đó truy vấn trạng thái bằng API của chủ đơn. Giữ kín liên kết thử và tránh ghi vào nhật ký. Hủy đơn cần `{"confirm":true,"reason":"Chọn nhầm gói"}`. Mã đơn là khóa chống hủy trùng. Đơn của người khác và đơn không tồn tại cùng trả 404.

### Báo cáo quản trị

GET dưới `/api/admin/ai/orders` dùng phiên quản trị riêng. Tài khoản thường bị từ chối. Các báo cáo dùng chung giới hạn lượt đọc quản trị. Chỉ thao tác đọc trong Phần B.

| Hậu tố | Nội dung |
| --- | --- |
| Đường dẫn gốc | Danh sách đơn |
| `/{code}` | Thông tin đơn, sự kiện theo thứ tự ghi, giao dịch đã che mã và các lần hoàn |
| `/review` | Giao dịch muộn, sai số tiền, xung đột mã hoặc cần xác nhận hoàn tiền |
| `/revenue` | Tổng thu, tiền hoàn, thu ròng, số lượt theo ngày và theo mã gói kèm phiên bản |
| `/export.csv` | CSV UTF-8 có BOM, không chứa email, ID tài khoản, khóa chống trùng, lý do hoặc dữ liệu gốc của cổng |

Dùng `limit` từ 1 đến 100, `offset` từ 0 đến 100000. Khi `has_more` đúng, tăng offset theo limit. Chi tiết hỗ trợ `event_limit` và `event_offset`. Lọc bằng `start`, `end` (YYYY-MM-DD, bao gồm cả ngày cuối theo múi giờ ứng dụng), `package_code`, `user_id`, `state`, `provider`, `min_amount`, `max_amount`. Danh sách, hàng chờ và CSV lọc theo ngày tạo đơn. CSV tối đa 50.000 đơn, cần thu hẹp khoảng khi vượt giới hạn.

Báo cáo doanh thu và CSV mặc định 30 ngày, tối đa 366 ngày. Ví dụ một đơn trả 50.000 đồng ngày 31/1, hoàn 10.000 và 5.000 đồng ngày 1/2. Ngày 31/1 ghi nhận 50.000, ngày 1/2 ghi nhận âm 15.000, cả kỳ còn 35.000. Khoản chưa xác nhận, tiền muộn chưa được ghi nhận vào đơn và đơn miễn phí không cộng vào doanh thu. Số tiền hoàn trong CSV là tổng hoàn thành công đến thời điểm xuất của từng đơn, nên có thể khác tổng hoàn phát sinh trong khoảng báo cáo.

Trong báo cáo doanh thu, `by_package` gộp tất cả phiên bản cùng mã và `by_version` tách riêng từng phiên bản. `undated_refunds_excluded` đếm các khoản hoàn thiếu ngày theo bộ lọc đơn trên toàn bộ lịch sử. Các khoản này nằm ở hàng chờ với mã `refund_date_missing`. Khi lọc theo ngày tạo đơn, hãy bỏ bộ lọc ngày để thấy cả các đơn cũ cần đối soát.

Chạy `python -m pytest tests/test_payment_api.py tests/test_ai_billing.py` trong thư mục backend với cơ sở dữ liệu kiểm thử biệt lập.
