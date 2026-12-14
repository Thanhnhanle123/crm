
'use strict';

// ==================================================
// 01. CONFIGURATION
// ==================================================

const $ = id => document.getElementById(id);
const c = window.CONFIG;

const PAGE_SIZE = 15;

const MONEY_FIELDS = [
    'income',
    'expense',
    'debt',
    'price',
    'down',
    'loan',
    'payment'
];

let token = '';
let data = [];
let editing = null;
let page = 0;
let busy = false;
let authenticated = false;
let loginPending = false;
let googleTokenClient = null;
let sessionVersion = 0;

// ==================================================
// 02. FORM CONFIGURATION
// ==================================================

const groups = [
    [
        'Khách hàng',
        'name:Họ tên:text|cccd:CCCD:text|phone:SĐT:tel|source:Nguồn khách:text|pos:POS:text|created:Ngày tiếp cận:date'
    ],
    [
        'Tài chính',
        'job:Nghề nghiệp:text|income:Thu nhập:number|expense:Chi tiêu:number|debt:Góp hiện tại:number'
    ],
    [
        'Khoản vay',
        'product:Sản phẩm:MC/2W,DL,Khác|vehicle:Tên xe:text|price:Giá xe:number|down:Trả trước:number|loan:Khoản vay:number|term:Kỳ hạn:number|payment:Góp tháng:number'
    ],
    [
        'Hồ sơ',
        'status:Trạng thái:Tiềm năng,Đang tư vấn,Chờ hồ sơ,Chờ thẩm định,Bổ sung hồ sơ,Đã duyệt,Chờ ký HĐ,Giải ngân,Từ chối,Đã hủy|contract:Mã hợp đồng:text|disbursed:Ngày giải ngân:date|first:Kỳ đầu:date|follow:Lịch chăm sóc:date|note:Ghi chú:textarea'
    ]
];

const fields = groups.flatMap(group =>
    group[1].split('|').map(item => item.split(':'))
);

// CCCD đặt cuối bảng để không làm lệch dữ liệu cũ.

const keys = [
    'id',
    ...fields
        .filter(item => item[0] !== 'cccd')
        .map(item => item[0]),
    'cccd'
];

// ==================================================
// 03. HELPER FUNCTIONS
// ==================================================

function today() {
    return new Date().toLocaleDateString('sv-SE', {
        timeZone: 'Asia/Ho_Chi_Minh'
    });
}

function currentMonth() {
    return today().slice(0, 7);
}

function selectedMonth() {
    return $('month').value || currentMonth();
}

function parseMoney(value) {
    const number = typeof value === 'number'
        ? value
        : Number(
            String(value ?? '')
                .replace(/\./g, '')
                .trim()
        );

    return Number.isFinite(number)
        ? Math.max(0, number)
        : 0;
}

function formatMoney(value) {
    const digits = String(value ?? '')
        .replace(/\D/g, '')
        .replace(/^0+(?=\d)/, '');

    return digits
        ? digits.replace(/\B(?=(\d{3})+(?!\d))/g, '.')
        : '';
}

function money(value) {
    return parseMoney(value).toLocaleString('vi-VN') + ' đ';
}

function bindMoneyInput(input) {
    input.type = 'text';
    input.inputMode = 'numeric';
    input.placeholder = '0';
    input.autocomplete = 'off';
    input.maxLength = 19;

    input.removeAttribute('min');
    input.removeAttribute('step');

    input.classList.add('money-input');

    input.addEventListener('input', () => {
        const position = input.selectionStart ?? input.value.length;

        const digitsBefore = input.value
            .slice(0, position)
            .replace(/\D/g, '')
            .length;

        input.value = formatMoney(input.value);

        let cursor = 0;
        let count = 0;

        while (
            cursor < input.value.length &&
            count < digitsBefore
        ) {
            if (/\d/.test(input.value[cursor])) {
                count++;
            }

            cursor++;
        }

        input.setSelectionRange(cursor, cursor);
    });
}

function msg(message = '') {
    $('msg').textContent = message;
}

function el(tag, text) {
    const element = document.createElement(tag);

    if (text !== undefined) {
        element.textContent = text;
    }

    return element;
}

function normalize(value) {
    return String(value || '')
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/đ/g, 'd')
        .trim();
}

function requireLogin() {
    if (!token || !authenticated) {
        throw new Error('Vui lòng đăng nhập Google trước.');
    }
}

function setLoginPending(value) {
    loginPending = value;
    $('login').disabled = value;
}

function assertSession(version) {
    if (version !== sessionVersion || !token) {
        throw new Error('Phiên đăng nhập đã thay đổi.');
    }
}

function maskCCCD(value) {
    const cccd = String(value || '');

    if (!cccd) {
        return '';
    }

    return cccd.length === 12
        ? '********' + cccd.slice(-4)
        : '********';
}

// ==================================================
// 04. GENERATE CUSTOMER FORM
// ==================================================

function buildForm() {
    $('fields').replaceChildren();

    for (const [title, raw] of groups) {

        const fieldset = el('fieldset');

        fieldset.append(el('legend', title));

        for (const [key, labelText, type] of raw
            .split('|')
            .map(item => item.split(':'))) {

            const label = el('label', labelText);

            const input = el(
                type.includes(',')
                    ? 'select'
                    : type === 'textarea'
                        ? 'textarea'
                        : 'input'
            );

            input.id = key;

            if (type.includes(',')) {

                for (const value of type.split(',')) {
                    input.append(el('option', value));
                }

            } else if (type !== 'textarea') {

                input.type = type;

                if (type === 'number') {
                    input.min = 0;
                    input.step = 1;
                }

                if (type === 'tel') {
                    input.inputMode = 'tel';
                    input.autocomplete = 'tel';
                }

            } else {

                input.rows = 4;
            }

            // Định dạng tiền tự động.

            if (MONEY_FIELDS.includes(key)) {
                bindMoneyInput(input);
            }

            // CCCD giữ nguyên số 0 ở đầu.

            if (key === 'cccd') {
                input.type = 'text';
                input.inputMode = 'numeric';
                input.maxLength = 12;
                input.pattern = '[0-9]{12}';
                input.placeholder = 'Nhập 12 số CCCD';
                input.autocomplete = 'off';

                input.addEventListener('input', () => {
                    input.value = input.value
                        .replace(/\D/g, '')
                        .slice(0, 12);
                });
            }

            input.required = [
                'name',
                'phone',
                'created'
            ].includes(key);

            label.append(input);
            fieldset.append(label);
        }

        $('fields').append(fieldset);
    }

    $('price').addEventListener('input', calculateLoan);
    $('down').addEventListener('input', calculateLoan);

    $('product').addEventListener('change', () => {
        if ($('product').value === 'MC/2W') {
            calculateLoan();
        }
    });
}

function calculateLoan() {
    if ($('product').value !== 'MC/2W') {
        return;
    }

    const price = parseMoney($('price').value);
    const down = parseMoney($('down').value);

    const loan = Math.max(0, price - down);

    $('loan').value = formatMoney(loan);
}

// ==================================================
// 05. GOOGLE SHEETS API
// ==================================================

function url(range) {
    const sheetName = c.sheetName.replaceAll("'", "''");

    return (
        'https://sheets.googleapis.com/v4/spreadsheets/' +
        encodeURIComponent(c.spreadsheetId) +
        '/values/' +
        encodeURIComponent(`'${sheetName}'!${range}`)
    );
}

async function api(endpoint, method = 'GET', body) {

    if (!token) {
        throw new Error('Cần đăng nhập Google.');
    }

    const version = sessionVersion;

    const headers = {
        Authorization: 'Bearer ' + token
    };

    if (body !== undefined) {
        headers['Content-Type'] = 'application/json';
    }

    const response = await fetch(endpoint, {
        method,
        headers,

        ...(body !== undefined
            ? { body: JSON.stringify(body) }
            : {})
    });

    assertSession(version);

    if (response.status === 401) {

        reset();

        throw new Error(
            'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.'
        );
    }

    if (!response.ok) {

        let detail = {};

        try {
            detail = await response.json();
        } catch (_) {}

        console.error('Google API Error:', detail);

        switch (response.status) {

            case 400:
                throw new Error(
                    detail?.error?.message ||
                    'Yêu cầu không hợp lệ. Kiểm tra cấu hình sheet.'
                );

            case 403:
                throw new Error(
                    'Tài khoản không có quyền truy cập hoặc ghi dữ liệu.'
                );

            case 404:
                throw new Error(
                    'Không tìm thấy Google Sheets hoặc chưa được cấp quyền.'
                );

            case 429:
                throw new Error(
                    'Quá nhiều yêu cầu. Vui lòng thử lại sau.'
                );

            default:
                throw new Error(
                    detail?.error?.message ||
                    `Google API Error: ${response.status}`
                );
        }
    }

    const result = await response.json();

    assertSession(version);

    return result;
}

// ==================================================
// 06. RESET SESSION
// ==================================================

function reset() {

    sessionVersion++;

    token = '';
    data = [];
    editing = null;
    page = 0;
    busy = false;
    authenticated = false;

    setLoginPending(false);

    $('work').hidden = true;
    $('login').hidden = false;
    $('logout').hidden = true;

    $('email').textContent = '';

    $('rows').replaceChildren();
    $('stats').replaceChildren();

    $('form').reset();
    $('save').disabled = false;

    $('search').value = '';
    $('month').value = currentMonth();

    if ($('targetMC')) {
        $('targetMC').value = '';
    }

    if ($('targetDL')) {
        $('targetDL').value = '';
    }

    if ($('targetProgress')) {
        $('targetProgress').replaceChildren();
    }

    if ($('targetMonth')) {
        $('targetMonth').textContent = '';
    }

    if ($('dialog').open) {
        $('dialog').close();
    }

    msg('');
}

// ==================================================
// 07. LOAD CUSTOMER DATA
// ==================================================

async function load() {

    const version = sessionVersion;

    const result = await api(
        url('A:X') + '?valueRenderOption=UNFORMATTED_VALUE'
    );

    assertSession(version);

    const values = result.values || [];
    const headers = values[0] || [];

    const oldKeys = keys.filter(key => key !== 'cccd');

    // Tự động bổ sung tiêu đề CCCD vào cột X.
    // Chỉ thực hiện nếu bảng cũ đúng cấu trúc.

    if (
        JSON.stringify(headers) ===
        JSON.stringify(oldKeys)
    ) {

        const occupied = values
            .slice(1)
            .some(row =>
                row[23] !== undefined &&
                row[23] !== ''
            );

        if (occupied) {
            throw new Error(
                'Cột X đã có dữ liệu. Vui lòng kiểm tra trước khi thêm CCCD.'
            );
        }

        await api(
            url('X1') + '?valueInputOption=RAW',
            'PUT',
            {
                values: [['cccd']]
            }
        );

        assertSession(version);

    } else if (
        JSON.stringify(headers) !==
        JSON.stringify(keys)
    ) {

        throw new Error(
            `Sai tiêu đề sheet ${c.sheetName}. ` +
            'Vui lòng kiểm tra dòng A1:X1.'
        );
    }

    data = values
        .slice(1)
        .map((row, index) => ({
            row: index + 2,

            ...Object.fromEntries(
                keys.map((key, column) => [
                    key,
                    String(row[column] ?? '')
                ])
            )
        }))
        .filter(customer => customer.id);

    if (authenticated) {
        render();
    }
}

// ==================================================
// 08. MONTHLY SALES DATA
// ==================================================

function getMonthlySales() {

    const month = selectedMonth();

    const contracts = data.filter(customer =>
        customer.status === 'Giải ngân' &&
        customer.disbursed &&
        customer.disbursed.startsWith(month)
    );

    const sum = product => contracts
        .filter(customer =>
            !product || customer.product === product
        )
        .reduce(
            (total, customer) =>
                total + parseMoney(customer.loan),
            0
        );

    return {
        month,
        contracts,
        total: sum(),
        mc: sum('MC/2W'),
        dl: sum('DL'),
        other: sum('Khác'),

        countMC: contracts.filter(
            customer => customer.product === 'MC/2W'
        ).length,

        countDL: contracts.filter(
            customer => customer.product === 'DL'
        ).length
    };
}

// ==================================================
// 09. DASHBOARD STATISTICS
// ==================================================

function renderDashboard() {

    const sales = getMonthlySales();

    const newCustomers = data.filter(customer =>
        customer.created.startsWith(sales.month)
    );

    const followUp = data.filter(customer =>
        customer.follow &&
        customer.follow <= today() &&
        !['Đã hủy', 'Từ chối'].includes(customer.status)
    );

    const stats = [
        ['Khách hàng mới', newCustomers.length],
        ['Đã giải ngân', sales.contracts.length],
        ['Tổng doanh số', money(sales.total)],
        ['Doanh số MC/2W', money(sales.mc)],
        ['Doanh số DL', money(sales.dl)],
        ['Lịch đến hạn', followUp.length]
    ];

    $('stats').replaceChildren();

    for (const [label, value] of stats) {

        const article = el('article', label);

        article.append(el('strong', value));

        $('stats').append(article);
    }
}

// ==================================================
// 10. MONTHLY TARGET STORAGE
// ==================================================

function targetStorageKey() {

    const account = $('email').textContent
        .trim()
        .toLowerCase();

    return [
        'nesta_crm_target_v1',
        c.spreadsheetId,
        c.sheetName,
        account,
        selectedMonth()
    ].join(':');
}

function getMonthlyTargets() {

    try {

        const raw = localStorage.getItem(
            targetStorageKey()
        );

        const targets = raw ? JSON.parse(raw) : {};

        return {
            mc: parseMoney(targets?.mc),
            dl: parseMoney(targets?.dl)
        };

    } catch (_) {

        return {
            mc: 0,
            dl: 0
        };
    }
}

function saveMonthlyTargets() {

    if (!authenticated) {
        return;
    }

    const targets = {
        mc: parseMoney($('targetMC').value),
        dl: parseMoney($('targetDL').value)
    };

    try {

        localStorage.setItem(
            targetStorageKey(),
            JSON.stringify(targets)
        );

        $('targetSaveStatus').textContent =
            'Đã tự động lưu chỉ tiêu';

    } catch (_) {

        $('targetSaveStatus').textContent =
            'Không thể lưu chỉ tiêu trên trình duyệt';
    }

    renderTargetProgress();
}

// ==================================================
// 11. BUILD TARGET DASHBOARD
// ==================================================

function buildTargetDashboard() {

    if ($('targetDashboard')) {
        return;
    }

    const section = el('section');

    section.id = 'targetDashboard';

    section.innerHTML = `
        <div class="target-heading">

            <div>
                <div class="eyebrow">
                    BUSINESS PERFORMANCE
                </div>

                <h2>Chỉ tiêu kinh doanh</h2>

                <p>
                    Theo dõi tiến độ hoàn thành
                    doanh số hàng tháng.
                </p>
            </div>

            <div class="target-month-box">
                <strong id="targetMonth"></strong>

                <small id="targetCalendar"></small>
            </div>

        </div>

        <div class="target-inputs">

            <label>
                Chỉ tiêu MC/2W (VNĐ)

                <input
                    id="targetMC"
                    type="text"
                    inputmode="numeric"
                    placeholder="200.000.000">
            </label>

            <label>
                Chỉ tiêu DL (VNĐ)

                <input
                    id="targetDL"
                    type="text"
                    inputmode="numeric"
                    placeholder="150.000.000">
            </label>

        </div>

        <div class="target-total-box">

            <div>
                <span>Tổng chỉ tiêu tháng</span>

                <strong id="targetTotal">0 đ</strong>
            </div>

            <small id="targetSaveStatus">
                Chỉ tiêu được lưu theo tháng trên trình duyệt
            </small>

        </div>

        <div id="targetProgress"></div>

        <div class="target-note">
            Doanh số được tính theo ngày giải ngân.
            Tổng chỉ tiêu gồm MC/2W và DL.
        </div>
    `;

    $('stats').insertAdjacentElement(
        'afterend',
        section
    );

    ['targetMC', 'targetDL'].forEach(id => {

        bindMoneyInput($(id));

        $(id).addEventListener(
            'input',
            saveMonthlyTargets
        );
    });

    injectTargetStyles();
}

// ==================================================
// 12. TARGET DASHBOARD CSS
// ==================================================

function injectTargetStyles() {

    if ($('nestaTargetStyles')) {
        return;
    }

    const style = el('style');

    style.id = 'nestaTargetStyles';

    style.textContent = `
        .money-input {
            font-variant-numeric: tabular-nums;
            letter-spacing: .2px;
        }

        #targetDashboard {
            padding: 24px;
            margin: 24px 0 32px;
            background: #ffffff;
            border: 1px solid #e2e8f0;
            border-radius: 18px;
            box-shadow: 0 3px 12px rgba(15,23,42,.04);
        }

        .target-heading {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 16px;
            flex-wrap: wrap;
        }

        .target-heading h2 {
            margin: 4px 0;
            font-size: 22px;
        }

        .target-heading p {
            color: #64748b;
            font-size: 13px;
            margin: 0;
        }

        .target-month-box {
            display: grid;
            gap: 4px;
            padding: 10px 16px;
            background: #eff6ff;
            border: 1px solid #dbeafe;
            border-radius: 10px;
        }

        #targetMonth {
            color: #1d4ed8;
            font-size: 14px;
        }

        #targetCalendar {
            color: #64748b;
            font-size: 11px;
        }

        .target-inputs {
            display: grid;
            grid-template-columns: repeat(2, minmax(0,1fr));
            gap: 16px;
            margin: 22px 0;
        }

        .target-inputs input {
            font-size: 19px;
            font-weight: 750;
            color: #16365c;
            min-height: 52px;
            background: #f8fafc;
        }

        .target-total-box {
            display: flex;
            align-items: center;
            justify-content: space-between;
            flex-wrap: wrap;
            gap: 12px;
            padding: 16px 20px;
            margin-bottom: 20px;
            border-radius: 12px;
            background: #f1f5f9;
        }

        .target-total-box span {
            display: block;
            font-size: 12px;
            color: #64748b;
        }

        #targetTotal {
            display: block;
            font-size: 25px;
            color: #16365c;
            font-weight: 800;
            overflow-wrap: anywhere;
        }

        #targetSaveStatus {
            color: #64748b;
            font-size: 11px;
        }

        #targetProgress {
            display: grid;
            grid-template-columns: repeat(3,minmax(0,1fr));
            gap: 16px;
        }

        .target-card {
            padding: 18px;
            border: 1px solid #e2e8f0;
            border-radius: 14px;
            background: #ffffff;
            min-width: 0;
        }

        .target-card.is-completed {
            border-color: #bbf7d0;
            background: #f0fdf4;
        }

        .target-card-title {
            display: flex;
            justify-content: space-between;
            align-items: center;
            flex-wrap: wrap;
            gap: 6px;
        }

        .target-card-title h3 {
            font-size: 15px;
            margin: 0;
        }

        .target-contract-count {
            color: #64748b;
            font-size: 11px;
        }

        .target-percent {
            font-size: 34px;
            font-weight: 800;
            line-height: 1.4;
            margin: 12px 0 4px;
            letter-spacing: -1px;
        }

        .target-percent.no-target {
            font-size: 17px;
            letter-spacing: 0;
        }

        .target-percent-label {
            color: #64748b;
            font-size: 11px;
        }

        .target-bar {
            height: 10px;
            background: #e2e8f0;
            border-radius: 20px;
            overflow: hidden;
            margin: 14px 0 18px;
        }

        .target-bar-fill {
            height: 100%;
            border-radius: 20px;
            transition: width .3s ease;
        }

        .target-detail {
            display: flex;
            align-items: center;
            justify-content: space-between;
            flex-wrap: wrap;
            gap: 5px;
            padding: 8px 0;
            font-size: 12px;
            border-bottom: 1px dashed #e2e8f0;
        }

        .target-detail:last-child {
            border-bottom: 0;
        }

        .target-detail span {
            color: #64748b;
        }

        .target-detail strong {
            font-size: 13px;
            font-variant-numeric: tabular-nums;
            overflow-wrap: anywhere;
        }

        .target-completed-label {
            margin-top: 12px;
            padding: 7px 10px;
            background: #dcfce7;
            color: #15803d;
            border-radius: 8px;
            font-size: 12px;
            font-weight: 700;
            text-align: center;
        }

        .target-note {
            margin-top: 16px;
            color: #64748b;
            font-size: 11px;
        }

        .customer-cccd {
            display: block;
            margin-top: 4px;
            color: #64748b;
            font-size: 11px;
        }

        @media (max-width: 1000px) {
            #targetProgress {
                grid-template-columns: repeat(2,minmax(0,1fr));
            }

            .target-card:last-child {
                grid-column: 1 / -1;
            }
        }

        @media (max-width: 600px) {

            #targetDashboard {
                padding: 14px;
                margin: 18px 0;
                border-radius: 12px;
            }

            .target-heading h2 {
                font-size: 19px;
            }

            .target-month-box {
                width: 100%;
            }

            .target-inputs {
                grid-template-columns: 1fr;
                gap: 12px;
                margin: 16px 0;
            }

            .target-inputs input {
                font-size: 18px;
            }

            #targetProgress {
                grid-template-columns: 1fr;
                gap: 12px;
            }

            .target-card {
                padding: 16px;
            }

            .target-percent {
                font-size: 30px;
            }

            .target-total-box {
                padding: 14px;
            }

            #targetTotal {
                font-size: 22px;
            }

            .money-input {
                font-size: 16px;
            }
        }
    `;

    document.head.append(style);
}

// ==================================================
// 13. RENDER TARGET DASHBOARD
// ==================================================

function renderTargetDashboard() {

    buildTargetDashboard();

    const targets = getMonthlyTargets();

    $('targetMC').value = targets.mc
        ? formatMoney(targets.mc)
        : '';

    $('targetDL').value = targets.dl
        ? formatMoney(targets.dl)
        : '';

    $('targetSaveStatus').textContent =
        'Chỉ tiêu được lưu theo tháng trên trình duyệt';

    renderTargetProgress();
}

// ==================================================
// 14. MONTH CALENDAR
// ==================================================

function getMonthCalendar() {

    const month = selectedMonth();

    const [year, monthNumber] = month
        .split('-')
        .map(Number);

    const totalDays = new Date(
        year,
        monthNumber,
        0
    ).getDate();

    const now = today();

    const isCurrentMonth = month === currentMonth();

    const isPastMonth = month < currentMonth();

    let elapsedDays = 0;
    let remainingDays = totalDays;

    if (isCurrentMonth) {

        elapsedDays = Number(now.slice(-2));

        // Bao gồm ngày hôm nay.

        remainingDays = totalDays - elapsedDays + 1;

    } else if (isPastMonth) {

        elapsedDays = totalDays;
        remainingDays = 0;
    }

    return {
        year,
        monthNumber,
        totalDays,
        elapsedDays,
        remainingDays,
        isCurrentMonth,
        isPastMonth
    };
}

// ==================================================
// 15. RENDER TARGET PROGRESS
// ==================================================

function renderTargetProgress() {

    const sales = getMonthlySales();
    const calendar = getMonthCalendar();

    const targetMC = parseMoney($('targetMC').value);
    const targetDL = parseMoney($('targetDL').value);

    const totalTarget = targetMC + targetDL;
    const totalAchieved = sales.mc + sales.dl;

    $('targetMonth').textContent =
        `Tháng ${calendar.monthNumber}/${calendar.year}`;

    if (calendar.isCurrentMonth) {

        $('targetCalendar').textContent =
            `Ngày ${calendar.elapsedDays}/${calendar.totalDays}` +
            ` · Còn ${calendar.remainingDays} ngày, kể cả hôm nay`;

    } else if (calendar.isPastMonth) {

        $('targetCalendar').textContent =
            'Tháng đã kết thúc';

    } else {

        $('targetCalendar').textContent =
            `Tháng sắp tới · ${calendar.totalDays} ngày`;
    }

    $('targetTotal').textContent = money(totalTarget);

    const items = [
        {
            title: 'MC / 2W',
            target: targetMC,
            achieved: sales.mc,
            count: sales.countMC,
            color: '#2563eb'
        },
        {
            title: 'Tiền mặt / DL',
            target: targetDL,
            achieved: sales.dl,
            count: sales.countDL,
            color: '#7c3aed'
        },
        {
            title: 'Tổng chỉ tiêu',
            target: totalTarget,
            achieved: totalAchieved,
            count: sales.countMC + sales.countDL,
            color: '#0891b2'
        }
    ];

    $('targetProgress').replaceChildren();

    for (const item of items) {

        const hasTarget = item.target > 0;

        const percent = hasTarget
            ? item.achieved / item.target * 100
            : 0;

        const remaining = Math.max(
            0,
            item.target - item.achieved
        );

        const exceeded = Math.max(
            0,
            item.achieved - item.target
        );

        const completed = hasTarget && percent >= 100;

        const dailyRequired =
            calendar.remainingDays > 0
                ? Math.ceil(
                    remaining / calendar.remainingDays
                )
                : 0;

        const color = completed
            ? '#15803d'
            : item.color;

        const article = el('article');

        article.className = 'target-card';

        if (completed) {
            article.classList.add('is-completed');
        }

        const heading = el('div');
        heading.className = 'target-card-title';

        const title = el('h3', item.title);

        const count = el(
            'span',
            `${item.count} hợp đồng`
        );

        count.className = 'target-contract-count';

        heading.append(title, count);

        const percentage = el(
            'div',
            hasTarget
                ? percent.toLocaleString('vi-VN', {
                    minimumFractionDigits: 1,
                    maximumFractionDigits: 1
                }) + '%'
                : 'Chưa đặt chỉ tiêu'
        );

        percentage.className = 'target-percent';
        percentage.style.color = color;

        if (!hasTarget) {
            percentage.classList.add('no-target');
        }

        const percentLabel = el(
            'div',
            'Tỷ lệ hoàn thành chỉ tiêu'
        );

        percentLabel.className = 'target-percent-label';

        const bar = el('div');
        bar.className = 'target-bar';

        bar.setAttribute('role', 'progressbar');
        bar.setAttribute('aria-label', item.title);
        bar.setAttribute('aria-valuemin', '0');
        bar.setAttribute('aria-valuemax', '100');

        bar.setAttribute(
            'aria-valuenow',
            String(Math.min(100, percent))
        );

        const fill = el('div');

        fill.className = 'target-bar-fill';
        fill.style.width = Math.min(100, percent) + '%';
        fill.style.background = color;

        bar.append(fill);

        article.append(
            heading,
            percentage,
            percentLabel,
            bar
        );

        article.append(
            createTargetDetail(
                'Chỉ tiêu',
                money(item.target)
            ),

            createTargetDetail(
                'Đã đạt',
                money(item.achieved),
                '#15803d'
            ),

            createTargetDetail(
                'Còn thiếu',
                hasTarget ? money(remaining) : '—',
                remaining > 0 ? '#dc2626' : '#15803d'
            )
        );

        if (hasTarget && calendar.remainingDays > 0) {

            article.append(
                createTargetDetail(
                    'Cần đạt mỗi ngày',
                    money(dailyRequired),
                    '#d97706'
                )
            );
        }

        if (completed) {

            article.append(
                createTargetDetail(
                    'Vượt chỉ tiêu',
                    money(exceeded),
                    '#15803d'
                )
            );

            const completedLabel = el(
                'div',
                '✓ Đã hoàn thành chỉ tiêu'
            );

            completedLabel.className =
                'target-completed-label';

            article.append(completedLabel);
        }

        $('targetProgress').append(article);
    }
}

function createTargetDetail(label, value, color) {

    const row = el('div');

    row.className = 'target-detail';

    const name = el('span', label);
    const amount = el('strong', value);

    if (color) {
        amount.style.color = color;
    }

    row.append(name, amount);

    return row;
}

// ==================================================
// 16. CUSTOMER TABLE
// ==================================================

function renderTable() {

    const query = normalize($('search').value);

    const list = data.filter(customer =>
        [
            customer.id,
            customer.name,
            customer.phone,
            customer.cccd,
            customer.contract,
            customer.pos,
            customer.vehicle,
            customer.product,
            customer.status
        ].some(value =>
            normalize(value).includes(query)
        )
    );

    // Khách hàng mới nhất lên đầu.

    list.sort((a, b) =>
        b.created.localeCompare(a.created) ||
        b.row - a.row
    );

    const totalPages = Math.max(
        1,
        Math.ceil(list.length / PAGE_SIZE)
    );

    page = Math.max(
        0,
        Math.min(page, totalPages - 1)
    );

    $('rows').replaceChildren();

    const currentList = list.slice(
        page * PAGE_SIZE,
        (page + 1) * PAGE_SIZE
    );

    if (!currentList.length) {

        const tr = el('tr');

        const td = el(
            'td',
            'Không tìm thấy khách hàng.'
        );

        td.colSpan = 6;
        td.style.textAlign = 'center';
        td.style.padding = '30px';

        tr.append(td);

        $('rows').append(tr);
    }

    for (const customer of currentList) {

        const tr = el('tr');

        // Thông tin khách hàng.

        const customerCell = el('td');

        const name = el('strong', customer.name);

        const phone = el('small', customer.phone);

        phone.style.display = 'block';
        phone.style.marginTop = '5px';

        customerCell.append(name, phone);

        if (customer.cccd) {

            const cccd = el(
                'small',
                'CCCD: ' + maskCCCD(customer.cccd)
            );

            cccd.className = 'customer-cccd';

            customerCell.append(cccd);
        }

        tr.append(customerCell);

        // Sản phẩm.

        tr.append(
            el('td', customer.product)
        );

        // Khoản vay.

        const loanCell = el(
            'td',
            money(customer.loan)
        );

        loanCell.style.fontWeight = '650';

        tr.append(loanCell);

        // Trạng thái.

        const statusCell = el('td');

        const status = el(
            'span',
            customer.status
        );

        status.className = 'status-badge';

        if (customer.status === 'Giải ngân') {

            status.classList.add('status-success');

        } else if (
            ['Từ chối', 'Đã hủy']
                .includes(customer.status)
        ) {

            status.classList.add('status-danger');

        } else if (
            [
                'Chờ thẩm định',
                'Bổ sung hồ sơ',
                'Chờ hồ sơ'
            ].includes(customer.status)
        ) {

            status.classList.add('status-warning');

        } else {

            status.classList.add('status-default');
        }

        statusCell.append(status);

        tr.append(statusCell);

        // Lịch chăm sóc.

        const followCell = el(
            'td',
            customer.follow || '—'
        );

        if (
            customer.follow &&
            customer.follow < today() &&
            !['Đã hủy', 'Từ chối']
                .includes(customer.status)
        ) {

            followCell.style.color = '#dc2626';
            followCell.style.fontWeight = '600';
        }

        tr.append(followCell);

        // Nút xem chi tiết.

        const actionCell = el('td');

        const button = el('button', 'Chi tiết');

        button.type = 'button';

        button.onclick = () => openCustomer(customer);

        actionCell.append(button);

        tr.append(actionCell);

        $('rows').append(tr);
    }

    $('page').textContent =
        `${page + 1}/${totalPages} · ${list.length} khách`;

    $('prev').disabled = page === 0;

    $('next').disabled = page >= totalPages - 1;
}

// ==================================================
// 17. RENDER APPLICATION
// ==================================================

function render() {

    if (!authenticated) {
        return;
    }

    if (!$('month').value) {
        $('month').value = currentMonth();
    }

    renderDashboard();
    renderTargetDashboard();
    renderTable();
}

// ==================================================
// 18. OPEN CUSTOMER FORM
// ==================================================

function openCustomer(customer = null) {

    if (!authenticated || !token) {

        msg('Vui lòng đăng nhập Google trước.');

        return;
    }

    if (busy) {
        return;
    }

    editing = customer
        ? { ...customer }
        : null;

    $('form').reset();

    const defaults = {
        created: today(),
        product: 'MC/2W',
        status: 'Tiềm năng'
    };

    for (const [key] of fields) {

        const value =
            customer?.[key] ??
            defaults[key] ??
            '';

        $(key).value = MONEY_FIELDS.includes(key)
            ? (
                value === ''
                    ? ''
                    : formatMoney(parseMoney(value))
            )
            : value;
    }

    if ($('dialog-title')) {

        $('dialog-title').textContent = editing
            ? 'Chi tiết khách hàng'
            : 'Thêm khách hàng mới';
    }

    $('save').textContent = editing
        ? 'Cập nhật khách hàng'
        : 'Lưu khách hàng';

    if (!$('dialog').open) {
        $('dialog').showModal();
    }
}

// ==================================================
// 19. GOOGLE LOGIN
// ==================================================

function initGoogleLogin() {

    if (!window.google?.accounts?.oauth2) {
        return false;
    }

    if (
        !c?.clientId ||
        c.clientId.startsWith('YOUR_')
    ) {

        msg('Chưa cấu hình Google Client ID.');

        return false;
    }

    if (googleTokenClient) {
        return true;
    }

    googleTokenClient =
        google.accounts.oauth2.initTokenClient({

            client_id: c.clientId,

            scope: [
                'https://www.googleapis.com/auth/spreadsheets',
                'https://www.googleapis.com/auth/userinfo.email'
            ].join(' '),

            callback: handleGoogleResponse,

            error_callback: error => {

                setLoginPending(false);

                console.error(
                    'Google OAuth Popup Error:',
                    error
                );

                switch (error.type) {

                    case 'popup_failed_to_open':

                        msg(
                            'Không mở được cửa sổ Google. ' +
                            'Kiểm tra quyền popup của trình duyệt.'
                        );

                        break;

                    case 'popup_closed':

                        msg(
                            'Bạn đã đóng cửa sổ đăng nhập.'
                        );

                        break;

                    default:

                        msg(
                            'Không thể đăng nhập Google: ' +
                            (error.type || 'Unknown error')
                        );
                }
            }
        });

    return true;
}

// ==================================================
// 20. HANDLE GOOGLE RESPONSE
// ==================================================

async function handleGoogleResponse(response) {

    if (response.error || !response.access_token) {

        reset();

        msg(
            response.error_description ||
            response.error ||
            'Đăng nhập Google thất bại.'
        );

        return;
    }

    token = response.access_token;

    const version = ++sessionVersion;

    try {

        msg('Đang xác thực tài khoản Google...');

        const user = await api(
            'https://www.googleapis.com/oauth2/v3/userinfo'
        );

        assertSession(version);

        if (!user.email) {
            throw new Error(
                'Không xác định được email tài khoản Google.'
            );
        }

        msg('Đang kiểm tra quyền truy cập Google Sheets...');

        await load();

        assertSession(version);

        authenticated = true;

        $('email').textContent = user.email;

        $('work').hidden = false;
        $('login').hidden = true;
        $('logout').hidden = false;

        $('month').value = currentMonth();

        page = 0;

        render();

        msg('Đăng nhập thành công.');

    } catch (error) {

        console.error(error);

        if (version === sessionVersion) {

            reset();

            msg(error.message);
        }

    } finally {

        if (version === sessionVersion) {
            setLoginPending(false);
        }
    }
}

// ==================================================
// 21. LOGIN BUTTON
// ==================================================

function login() {

    if (loginPending) {
        return;
    }

    if (!initGoogleLogin()) {

        msg(
            'Google SDK chưa sẵn sàng hoặc cấu hình chưa đúng.'
        );

        return;
    }

    try {

        msg('');

        setLoginPending(true);

        // Phải gọi trực tiếp từ sự kiện click.

        googleTokenClient.requestAccessToken({
            prompt: 'select_account'
        });

    } catch (error) {

        setLoginPending(false);

        console.error(error);

        msg(
            'Không thể mở đăng nhập: ' +
            error.message
        );
    }
}

// ==================================================
// 22. LOGOUT
// ==================================================

function logout() {

    const oldToken = token;

    reset();

    if (
        oldToken &&
        window.google?.accounts?.oauth2
    ) {

        google.accounts.oauth2.revoke(
            oldToken,
            () => {
                console.log('Google token revoked.');
            }
        );
    }

    msg('Đã đăng xuất.');
}

// ==================================================
// 23. VALIDATE CUSTOMER
// ==================================================

function validateCustomer() {

    if (!$('name').value.trim()) {

        throw new Error(
            'Vui lòng nhập họ tên khách hàng.'
        );
    }

    if (!$('phone').value.trim()) {

        throw new Error(
            'Vui lòng nhập số điện thoại.'
        );
    }

    const cccd = $('cccd').value.trim();

    if (cccd && !/^\d{12}$/.test(cccd)) {

        throw new Error(
            'CCCD phải đủ 12 chữ số.'
        );
    }

    if (!$('created').value) {

        throw new Error(
            'Vui lòng nhập ngày tiếp cận.'
        );
    }

    for (const key of MONEY_FIELDS) {

        const value = parseMoney($(key).value);

        if (!Number.isSafeInteger(value)) {

            throw new Error(
                'Số tiền không hợp lệ hoặc quá lớn.'
            );
        }
    }

    const price = parseMoney($('price').value);
    const down = parseMoney($('down').value);
    const loan = parseMoney($('loan').value);

    if (
        $('product').value === 'MC/2W' &&
        down > price
    ) {

        throw new Error(
            'Tiền trả trước không được lớn hơn giá xe.'
        );
    }

    if ($('status').value === 'Giải ngân') {

        if (!$('disbursed').value) {

            throw new Error(
                'Vui lòng nhập ngày giải ngân.'
            );
        }

        if (loan <= 0) {

            throw new Error(
                'Khoản vay giải ngân phải lớn hơn 0.'
            );
        }
    }
}

// ==================================================
// 24. SAVE CUSTOMER
// ==================================================

async function saveCustomer(event) {

    event.preventDefault();

    if (busy) {
        return;
    }

    try {

        requireLogin();

        validateCustomer();

    } catch (error) {

        alert(error.message);

        return;
    }

    const version = sessionVersion;

    busy = true;

    $('save').disabled = true;
    $('cancel').disabled = true;

    $('save').textContent = 'Đang lưu...';

    let writeCompleted = false;

    try {

        const id = editing?.id || crypto.randomUUID();

        // Lưu đúng thứ tự cột Google Sheets.
        // Tiền lưu dạng số.
        // CCCD và SĐT lưu dạng chuỗi.

        const values = keys.map(key => {

            if (key === 'id') {
                return id;
            }

            const value = $(key).value.trim();

            if (MONEY_FIELDS.includes(key)) {

                return value === ''
                    ? ''
                    : parseMoney(value);
            }

            return value;
        });

        if (editing) {

            // Đọc lại dữ liệu để hạn chế ghi đè.

            await load();

            assertSession(version);

            const matches = data.filter(
                customer => customer.id === id
            );

            if (
                matches.length !== 1 ||
                keys.some(key =>
                    matches[0][key] !== editing[key]
                )
            ) {

                throw new Error(
                    'Dữ liệu đã thay đổi. ' +
                    'Vui lòng đóng và mở lại hồ sơ.'
                );
            }

            const row = matches[0].row;

            await api(
                url(`A${row}:X${row}`) +
                '?valueInputOption=RAW',

                'PUT',

                {
                    values: [values]
                }
            );

        } else {

            await api(
                url('A:X') +
                ':append?valueInputOption=RAW' +
                '&insertDataOption=INSERT_ROWS',

                'POST',

                {
                    values: [values]
                }
            );
        }

        writeCompleted = true;

        assertSession(version);

        $('dialog').close();

        editing = null;

        await load();

        page = 0;

        render();

        msg(
            'Đã lưu thông tin khách hàng thành công.'
        );

    } catch (error) {

        console.error(error);

        if (writeCompleted) {

            alert(
                'Dữ liệu đã được lưu nhưng chưa tải lại ' +
                'được danh sách. Vui lòng làm mới trang, ' +
                'không nhập lại hồ sơ.'
            );

        } else {

            alert(error.message);
        }

    } finally {

        if (version === sessionVersion) {

            busy = false;

            $('save').disabled = false;
            $('cancel').disabled = false;

            $('save').textContent = editing
                ? 'Cập nhật khách hàng'
                : 'Lưu khách hàng';
        }
    }
}

// ==================================================
// 25. REFRESH DATA
// ==================================================

async function refreshData() {

    if (busy) {
        return;
    }

    try {

        requireLogin();

        msg('Đang đồng bộ Google Sheets...');

        $('refresh').disabled = true;

        await load();

        msg('Đã đồng bộ dữ liệu.');

    } catch (error) {

        msg(error.message);

    } finally {

        $('refresh').disabled = false;
    }
}

// ==================================================
// 26. BIND EVENTS
// ==================================================

function bindEvents() {

    $('login').type = 'button';
    $('logout').type = 'button';

    $('login').onclick = login;
    $('logout').onclick = logout;

    $('month').onchange = () => {

        if (!$('month').value) {
            $('month').value = currentMonth();
        }

        render();
    };

    $('search').oninput = () => {

        page = 0;

        renderTable();
    };

    $('prev').onclick = () => {

        page--;

        renderTable();
    };

    $('next').onclick = () => {

        page++;

        renderTable();
    };

    $('add').onclick = () => openCustomer();

    $('cancel').onclick = event => {

        event.preventDefault();

        if (!busy) {

            $('dialog').close();

            editing = null;
        }
    };

    $('dialog').addEventListener('cancel', event => {

        if (busy) {
            event.preventDefault();
        }
    });

    $('refresh').onclick = refreshData;

    $('form').onsubmit = saveCustomer;

    // Đồng bộ chỉ tiêu khi thay đổi ở tab khác.

    window.addEventListener('storage', event => {

        if (
            authenticated &&
            event.key === targetStorageKey()
        ) {

            renderTargetDashboard();
        }
    });
}

// ==================================================
// 27. INITIALIZE APPLICATION
// ==================================================

function init() {

    if (!c?.spreadsheetId || !c?.sheetName) {

        msg(
            'Vui lòng kiểm tra cấu hình trong config.js.'
        );

        $('login').disabled = true;

        return;
    }

    buildForm();

    buildTargetDashboard();

    bindEvents();

    reset();

    $('month').value = currentMonth();

    $('search').placeholder =
        'Tìm tên, CCCD, SĐT, mã hợp đồng...';

    if (window.google?.accounts?.oauth2) {

        initGoogleLogin();
    }

    console.log(
        'NESTA Finance CRM v2.1 initialized.'
    );
}

if (document.readyState === 'loading') {

    document.addEventListener(
        'DOMContentLoaded',
        init,
        { once: true }
    );

} else {

    init();
}
