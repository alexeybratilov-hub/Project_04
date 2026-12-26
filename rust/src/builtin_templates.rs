/// Встроенные обезличенные DOCX-шаблоны (8 форм из рабочего комплекта ОТ).
/// В исходники входят только формы с тегами {{...}}; персональные данные сотрудников
/// и реквизиты конкретной организации заменены тегами профиля/шаблона.
pub struct BuiltinDocx {
    pub id: &'static str,
    pub key: &'static str,
    pub name: &'static str,
    pub category: &'static str,
    pub tab_id: &'static str,
    pub naming_pattern: &'static str,
    pub description: &'static str,
    pub bytes: &'static [u8],
}

pub const BUILTIN_DOCX: &[BuiltinDocx] = &[
    BuiltinDocx {
        id: "builtin_vvodny", key: "Вводный", name: "Вводный инструктаж (лист регистрации)",
        category: "Инструктажи", tab_id: "tab_employees",
        naming_pattern: "{№}_Вводный_{ФИО}_{должность}_{год}",
        description: "Лист регистрации вводного инструктажа по охране труда и ГО и ЧС.",
        bytes: include_bytes!("../assets/templates/Вводный.docx"),
    },
    BuiltinDocx {
        id: "builtin_sl", key: "СЛ", name: "Стажировка и допуск к самостоятельной работе (СЛ)",
        category: "Стажировка", tab_id: "tab_employees",
        naming_pattern: "{№}_СЛ_{ФИО}_{должность}_{год}",
        description: "Распоряжения о стажировке и допуске + стажировочный лист.",
        bytes: include_bytes!("../assets/templates/СЛ.docx"),
    },
    BuiltinDocx {
        id: "builtin_list_itr", key: "Лист_ИТР", name: "Лист ознакомления — ИТР",
        category: "Ознакомление", tab_id: "tab_employees",
        naming_pattern: "{№}_Лист_ИТР_{ФИО}_{должность}_{год}",
        description: "Лист ознакомления с локальными нормативными актами для ИТР.",
        bytes: include_bytes!("../assets/templates/Лист_ИТР.docx"),
    },
    BuiltinDocx {
        id: "builtin_list_workers", key: "Лист_Рабочие", name: "Лист ознакомления — рабочие",
        category: "Ознакомление", tab_id: "tab_employees",
        naming_pattern: "{№}_Лист_Рабочие_{ФИО}_{должность}_{год}",
        description: "Лист ознакомления с ЛНА и инструкциями для рабочих профессий.",
        bytes: include_bytes!("../assets/templates/Лист_Рабочие.docx"),
    },
    BuiltinDocx {
        id: "builtin_list_office", key: "Лист_Офис", name: "Лист ознакомления — офис",
        category: "Ознакомление", tab_id: "tab_employees",
        naming_pattern: "{№}_Лист_Офис_{ФИО}_{должность}_{год}",
        description: "Лист ознакомления с ЛНА для офисных работников.",
        bytes: include_bytes!("../assets/templates/Лист_Офис.docx"),
    },
    BuiltinDocx {
        id: "builtin_mo", key: "МО", name: "Направление на медицинский осмотр (МО)",
        category: "Медосмотры и МО", tab_id: "tab_employees",
        naming_pattern: "{№}_МО_{ФИО}_{должность}_{год}",
        description: "Направление на предварительный/периодический/внеочередной медосмотр.",
        bytes: include_bytes!("../assets/templates/МО.docx"),
    },
    BuiltinDocx {
        id: "builtin_pso", key: "ПСО", name: "Направление на психиатрическое освидетельствование (ПСО)",
        category: "Медосмотры и МО", tab_id: "tab_employees",
        naming_pattern: "{№}_ПСО_{ФИО}_{должность}_{год}",
        description: "Направление на психиатрическое освидетельствование по приказу 342н.",
        bytes: include_bytes!("../assets/templates/ПСО.docx"),
    },
    BuiltinDocx {
        id: "builtin_ppe_tech", key: "ТЕХНИКИ_СИЗ", name: "Личная карточка учёта выдачи СИЗ (техники)",
        category: "СИЗ", tab_id: "tab_employees",
        naming_pattern: "{№}_ТЕХНИКИ_СИЗ_{ФИО}_{должность}_{год}",
        description: "Личная карточка учёта выдачи СИЗ для техников (нормы, выдача, возврат).",
        bytes: include_bytes!("../assets/templates/ТЕХНИКИ_СИЗ.docx"),
    },
];

pub fn all() -> &'static [BuiltinDocx] { BUILTIN_DOCX }

pub fn find_by_id(id: &str) -> Option<&'static BuiltinDocx> {
    BUILTIN_DOCX.iter().find(|t| t.id == id)
}

pub fn find_by_key(key: &str) -> Option<&'static BuiltinDocx> {
    BUILTIN_DOCX.iter().find(|t| t.key.eq_ignore_ascii_case(key.trim()))
}

pub fn bytes_by_key(key: &str) -> Option<&'static [u8]> {
    find_by_key(key).map(|t| t.bytes)
}