use crate::dates;
use crate::documents;
use crate::docx;
use crate::llm::{self, PiiContext};
use crate::model::{self, Obj};
use crate::store;
use anyhow::Result;
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::Sender;
use std::sync::Arc;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PositionScope { None, Iot, Induction, Internship }

#[derive(Debug, Clone)]
pub struct NormDocType {
    pub id: &'static str,
    pub title: &'static str,
    pub category: &'static str,
    pub file_stem: &'static str,
    pub group: &'static str,
    pub requirements: &'static str,
    pub legal: &'static str,
    pub per_position: PositionScope,
    pub default_selected: bool,
}

const G_REG: &str = "Положения (базовые ЛНА)";
const G_PROG: &str = "Программы инструктажей и стажировки";
const G_ORDER: &str = "Приказы и организационные документы";
const G_PLAN: &str = "Планы, перечни и нормы";

fn doc(id: &'static str, title: &'static str, category: &'static str, file_stem: &'static str, group: &'static str, requirements: &'static str, legal: &'static str, per_position: PositionScope, default_selected: bool) -> NormDocType {
    NormDocType { id, title, category, file_stem, group, requirements, legal, per_position, default_selected }
}

/// Каталог видов нормативных документов для полного нормокомплекта организации.
pub fn catalog() -> Vec<NormDocType> {
    use PositionScope::*;
    vec![
        // ---- Положения ----
        doc("sut", "Положение о системе управления охраной труда (СУОТ)", "Положения", "Положение_СУОТ", G_REG,
            "Разработай положение о СУОТ: цели и задачи, политика в области ОТ, распределение обязанностей руководителя, специалиста по ОТ, руководителей подразделений и работников; процедуры управления профессиональными рисками, организации обучения, инструктажей, стажировки, медосмотров, обеспечения СИЗ, оценки условий труда, расследования несчастных случаев и микротравм, внутреннего контроля; порядок планирования мероприятий и отчётности. Опиши структуру СУОТ и взаимодействие её элементов.",
            "ТК РФ (разд. X); Приказ Минтруда России от 29.10.2021 № 776н; ФЗ № 426-ФЗ; ФЗ № 125-ФЗ", None, true),
        doc("training", "Положение о порядке обучения и проверки знаний требований охраны труда", "Положения", "Положение_об_обучении_и_проверке_знаний", G_REG,
            "Опиши порядок обучения по ОТ и проверки знаний: категории обучаемых (руководители и специалисты, работники рабочих профессий, лица, проводящие инструктажи), виды инструктажей (вводный, первичный, повторный, внеплановый, целевой), сроки, программы, порядок допуска к самостоятельной работе, стажировка, проверка знаний, комиссия, протоколы, удостоверения, фиксация результатов, контроль сроков.",
            "Постановление Правительства РФ от 24.12.2021 № 2464; ТК РФ, ст. 225", None, true),
        doc("medical", "Положение о проведении предварительных и периодических медицинских осмотров", "Положения", "Положение_о_медосмотрах", G_REG,
            "Опиши порядок направления работников на предварительные и периодические медицинские осмотры, психиатрические освидетельствования, внеочередные осмотры: кто подлежит, периодичность по профессиям и вредным факторам, перечень документов, обязанности работника и работодателя, действия по результатам (допуск, перевод, отстранение), учёт и контроль сроков, хранение заключений.",
            "ТК РФ, ст. 212, 213, 220; Приказ Минздрава России от 28.01.2021 № 29н; Приказ Минздрава России от 20.05.2022 № 342н", None, true),
        doc("internship_reg", "Положение о проведении стажировки на рабочем месте", "Положения", "Положение_о_стажировке", G_REG,
            "Разработай положение о стажировке на рабочем месте: цель, категории работников, допуск к самостоятельной работе, продолжительность (не менее 2 смен), назначение наставника, программа стажировки, обязанности наставника и стажёра, контроль прохождения, стажировочный лист, допуск к самостоятельной работе, документы и хранение.",
            "Постановление Правительства РФ от 24.12.2021 № 2464, пп. 27–34; ТК РФ", None, true),
        doc("instruction_dev", "Положение о разработке инструкций по охране труда", "Положения", "Положение_о_разработке_инструкций", G_REG,
            "Опиши порядок разработки, согласования, утверждения, пересмотра и хранения инструкций по охране труда: перечень должностей и видов работ, структура инструкции (общие требования, требования перед началом, во время и по окончании работы, аварийные ситуации), участие работников, срок пересмотра, учёт и ознакомление работников, выдача и изъятие.",
            "ТК РФ, ст. 212; Приказ Минтруда России от 29.10.2021 № 772н", None, true),
        doc("accident", "Положение о расследовании и учёте несчастных случаев на производстве", "Положения", "Положение_о_расследовании_НС", G_REG,
            "Опиши порядок действий при несчастном случае: первая помощь, сохранение обстановки, извещения, формирование комиссии, сроки расследования, опросы, документы, оформление акта, учёт и регистрация, направление в СФР и инспекцию, учёт микротравм, хранение документов, ежегодный анализ.",
            "ТК РФ, ст. 227–231; ФЗ № 125-ФЗ; Постановление Минтруда России от 24.10.2002 № 73", None, true),
        doc("ot_service", "Положение о службе (специалисте) по охране труда", "Положения", "Положение_о_службе_ОТ", G_REG,
            "Определи задачи, функции, права и обязанности специалиста по охране труда, порядок его назначения, подчинения и взаимодействия с руководителями и работниками, планирование и отчётность, состав документации. Учти численность работников и необходимость создания службы или введения специалиста.",
            "ТК РФ, ст. 217, 218; Приказ Минтруда России от 22.09.2021 № 652н", None, true),
        doc("ppe_reg", "Положение об обеспечении работников средствами индивидуальной защиты", "Положения", "Положение_об_обеспечении_СИЗ", G_REG,
            "Опиши порядок определения потребности в СИЗ, выбор средств по ЕТН и результатам СОУТ, порядок приобретения, приёма на склад, выдачи работникам, ношения, ухода, хранения, ремонта, замены, возврата, списания; ведение личных карточек учёта выдачи СИЗ, журналов, контроль сроков носки; ответственность; случаи дежурных СИЗ.",
            "ТК РФ, ст. 214, 221, 225; Приказ Минтруда России от 29.10.2021 № 766н; Приказ Минтруда России от 29.10.2021 № 767н", None, true),
        doc("washing_reg", "Положение по обеспечению работников смывающими и обезвреживающими средствами", "Положения", "Положение_о_смывающих_средствах", G_REG,
            "Опиши порядок выдачи смывающих и обезвреживающих средств, дозирования, виды средств, нормы, учёт выдачи, контроль сроков годности, условия хранения, случаи выдачи дерматологических средств, обязанности работников.",
            "Приказ Минтруда России от 29.10.2021 № 766н; Приказ Минтруда России от 29.10.2021 № 767н", None, true),
        doc("microtrauma_reg", "Положение об учёте и расследовании микротравм", "Положения", "Положение_об_учёте_микротравм", G_REG,
            "Разработай порядок учёта и расследования микротравм: определения, когда применяется, действия работника и руководителя, осмотр, опрос, оформление справки, регистрация в журнале, сроки, анализ причин, корректирующие мероприятия, отчётность.",
            "ТК РФ, ст. 226; Постановление Правительства РФ от 24.12.2021 № 2464; Приказ Минтруда России от 15.09.2021 № 632н", None, true),
        doc("risks_reg", "Положение о системе управления профессиональными рисками", "Положения", "Положение_об_управлении_рисками", G_REG,
            "Опиши порядок выявления опасностей, оценки и управления профессиональными рисками: объекты, методы, критерии, реестр рисков, карты рисков, меры снижения рисков, мониторинг и пересмотр, ответственность. Увяжи с результатами СОУТ и производственным контролем.",
            "ТК РФ, ст. 209, 212, 218; ФЗ № 426-ФЗ; Приказ Минтруда России от 29.10.2021 № 776н", None, true),
        doc("first_aid", "Положение об оказании первой помощи пострадавшим на производстве", "Положения", "Положение_о_первой_помощи", G_REG,
            "Определи порядок оказания первой помощи: перечень состояний, лица, обязанные оказывать помощь, оснащение аптечек и укладок, порядок действий при несчастном случае, вызов скорой помощи, обучение работников, учёт аптечек.",
            "ТК РФ, ст. 214; ФЗ № 323-ФЗ; Приказ Минздрава России от 04.05.2012 № 477н", None, true),
        doc("fire_safety_reg", "Положение о пожарной безопасности (противопожарном режиме)", "Положения", "Положение_о_пожарной_безопасности", G_REG,
            "Разработай положение о противопожарном режиме: ответственные лица, порядок содержания территории, зданий и помещений, эвакуационные пути и выходы, противопожарное оборудование, действия при пожаре, эвакуация, обучение и инструктажи по пожарной безопасности, запреты и ограничения, документы и журналы.",
            "ФЗ № 69-ФЗ; Правила противопожарного режима, утв. постановлением Правительства РФ от 16.09.2020 № 1479", None, true),

        // ---- Программы ----
        doc("intro_program", "Программа вводного инструктажа по охране труда", "Программы", "Программа_вводного_инструктажа", G_PROG,
            "Составь программу вводного инструктажа по охране труда: общие сведения об организации, законодательство, СУОТ, режим труда, правила внутреннего трудового распорядка, опасные и вредные факторы, СИЗ, санитарно-бытовое обслуживание, порядок обучения и инструктажей, первая помощь, действия при несчастном случае и пожаре. Разбей на темы с количеством часов/кратким содержанием.",
            "Постановление Правительства РФ от 24.12.2021 № 2464, п. 14; Приказ Минтруда России от 29.10.2021 № 776н", None, true),
        doc("induction_program", "Программа первичного (повторного) инструктажа на рабочем месте для должности «{position}»", "Программы", "Программа_инструктажа_{position}", G_PROG,
            "Составь программу первичного и повторного инструктажа на рабочем месте для указанной должности с учётом вредных факторов, категории, требований инструкций по охране труда, безопасных приёмов работ, СИЗ, действий при аварийных ситуациях. Разбей на темы с кратким содержанием и формой проверки.",
            "Постановление Правительства РФ от 24.12.2021 № 2464, пп. 16–17; Приказ Минтруда России от 29.10.2021 № 776н", Induction, false),
        doc("internship_program", "Программа стажировки на рабочем месте для должности «{position}»", "Программы", "Программа_стажировки_{position}", G_PROG,
            "Составь программу стажировки на рабочем месте для указанной должности: цель, срок (не менее 2 смен), наставник, темы стажировки и количество часов, место проведения, требования по охране труда, СИЗ, оценка знаний, итоговый документ. Учти вредные факторы и категорию работника.",
            "Постановление Правительства РФ от 24.12.2021 № 2464, пп. 27–34", Internship, false),
        doc("fire_intro_program", "Программа вводного противопожарного инструктажа", "Программы", "Программа_вводного_противопожарного_инструктажа", G_PROG,
            "Составь программу вводного противопожарного инструктажа: общие сведения о пожарной безопасности, опасные факторы пожара, требования противопожарного режима, первичные средства пожаротушения, действия при пожаре и эвакуации, вызов пожарной охраны, ответственные лица.",
            "Приказ МЧС России от 18.11.2021 № 806; Правила противопожарного режима № 1479", None, false),
        doc("iot", "Инструкция по охране труда для должности «{position}»", "Инструкции по ОТ", "ИОТ_{position}", G_PROG,
            "Разработай инструкцию по охране труда по профессии/должности: I. Общие требования охраны труда (требования к работнику, допуску, СИЗ, режиму); II. Требования перед началом работы; III. Требования во время работы; IV. Требования в аварийных ситуациях; V. Требования по окончании работы. Учти конкретные вредные факторы, категорию, гарантии и при необходимости требования электро- и пожарной безопасности. Оформи нумерованными пунктами, без лишних вступлений.",
            "ТК РФ, ст. 212; Приказ Минтруда России от 29.10.2021 № 772н; Постановление Правительства РФ № 2464", Iot, false),

        // ---- Приказы ----
        doc("order_ot_service", "Приказ об организации охраны труда и назначении ответственных лиц", "Приказы", "Приказ_об_организации_охраны_труда", G_ORDER,
            "Подготовь проект приказа: назначить ответственного за организацию работ по охране труда (специалиста по ОТ), руководителей, ответственных за инструктажи, стажировки, СИЗ, медосмотры, пожарную безопасность, электрохозяйство при наличии; утвердить перечень должностей и ответственных; установить сроки. Оставь поля ФИО/должности в виде ____, если они не заданы в реквизитах.",
            "ТК РФ, ст. 214, 217, 218; Правила противопожарного режима № 1479", None, false),
        doc("order_ppe_norms", "Приказ об утверждении норм выдачи СИЗ и смывающих средств", "Приказы", "Приказ_об_утверждении_норм_выдачи_СИЗ", G_ORDER,
            "Подготовь приказ об утверждении норм бесплатной выдачи СИЗ и смывающих средств по профессиям/должностям организации, назначении ответственных за хранение и выдачу, ведении личных карточек, ознакомлении работников. Приложи перечень норм на основе ЕТН и СОУТ.",
            "Приказ Минтруда России от 29.10.2021 № 766н; Приказ Минтруда России от 29.10.2021 № 767н", None, false),
        doc("order_medical", "Приказ об организации проведения медицинских осмотров", "Приказы", "Приказ_об_организации_медосмотров", G_ORDER,
            "Подготовь приказ об организации предварительных и периодических медицинских осмотров и психиатрических освидетельствований: утвердить поименный список/контингент, обязанности ответственного, сроки направления, взаимодействие с медицинской организацией, контроль прохождения и допуска к работе.",
            "ТК РФ, ст. 213, 214; Приказ Минздрава России от 28.01.2021 № 29н", None, false),
        doc("order_fire", "Приказ о назначении ответственного за пожарную безопасность", "Приказы", "Приказ_о_противопожарной_безопасности", G_ORDER,
            "Подготовь приказ о назначении ответственного за пожарную безопасность, проведении противопожарных инструктажей и занятий, утверждении порядка действий при пожаре, содержании средств пожаротушения и эвакуационных путей.",
            "Правила противопожарного режима № 1479; ФЗ № 69-ФЗ", None, false),
        doc("order_electro", "Приказ о назначении ответственного за электрохозяйство", "Приказы", "Приказ_о_назначении_ответственного_за_электрохозяйство", G_ORDER,
            "Подготовь проект приказа о назначении ответственного за электрохозяйство и его заместителя, утверждении перечня должностей с группами по электробезопасности, порядка присвоения групп и проверки знаний. Если должности/ФИО не указаны — оставь заполняемые поля.",
            "Правила технической эксплуатации электроустановок; Правила по охране труда при эксплуатации электроустановок", None, false),
        doc("order_high_risk", "Приказ об утверждении перечня работ повышенной опасности", "Приказы", "Приказ_об_утверждении_перечня_работ_повышенной_опасности", G_ORDER,
            "Подготовь приказ об утверждении перечня работ повышенной опасности, порядке их выполнения по наряду-допуску, назначении ответственных лиц, ведении журнала учёта работ по наряду-допуску.",
            "ТК РФ, ст. 214; Правила по охране труда (по видам работ); локальные акты", None, false),
        doc("order_commission", "Приказ о создании комиссии по проверке знаний требований охраны труда", "Приказы", "Приказ_о_комиссии_по_проверке_знаний", G_ORDER,
            "Подготовь приказ о создании постоянно действующей комиссии по проверке знаний требований охраны труда: председатель, члены, секретарь, программа обучения, порядок проверки знаний и оформления протоколов, сроки.",
            "Постановление Правительства РФ от 24.12.2021 № 2464, пп. 78–90", None, false),
        doc("order_instruction_approval", "Приказ об утверждении инструкций по охране труда и перечня инструкций", "Приказы", "Приказ_об_утверждении_инструкций_по_ОТ", G_ORDER,
            "Подготовь приказ об утверждении перечня инструкций по охране труда по должностям и видам работ, сроков их разработки и пересмотра, ответственных лиц; приложи перечень инструкций.",
            "ТК РФ, ст. 212; Приказ Минтруда России от 29.10.2021 № 772н", None, false),

        // ---- Планы, перечни и нормы ----
        doc("action_plan", "План мероприятий по улучшению условий и охраны труда на год", "Планы", "План_мероприятий_по_ОТ", G_PLAN,
            "Составь план мероприятий по улучшению условий и охраны труда на указанный год: наименование мероприятий, правовое основание, сроки, ответственные, источники финансирования, ожидаемый результат. Включи организационные, санитарно-гигиенические, лечебно-профилактические, обучение, СИЗ, СОУТ, медосмотры, противопожарные мероприятия. Оформи таблицей в текстовом виде.",
            "ТК РФ, ст. 226; Приказ Минтруда России от 29.10.2021 № 776н", None, false),
        doc("fire_action_plan", "План мероприятий по обеспечению пожарной безопасности на год", "Планы", "План_мероприятий_по_пожарной_безопасности", G_PLAN,
            "Составь годовой план мероприятий по обеспечению пожарной безопасности: мероприятия, сроки, ответственные, отметка о выполнении. Включи проверку средств пожаротушения, эвакуационных путей, обучение и инструктажи, тренировки.",
            "Правила противопожарного режима № 1479", None, false),
        doc("sout_workplaces", "Перечень рабочих мест, подлежащих специальной оценке условий труда", "СОУТ", "Перечень_рабочих_мест_для_СОУТ", G_PLAN,
            "Сформируй перечень рабочих мест для СОУТ на основе штатного расписания: №, подразделение, должность/профессия, количество работников (если неизвестно — поле для заполнения), вредные факторы, класс условий труда (если уже известен), примечание. Не включай персональные данные.",
            "ФЗ № 426-ФЗ «О специальной оценке условий труда»; Методика проведения СОУТ", None, false),
        doc("ppe_norms", "Нормы бесплатной выдачи СИЗ и смывающих средств по профессиям", "СИЗ", "Нормы_выдачи_СИЗ", G_PLAN,
            "Составь сводные нормы выдачи СИЗ и смывающих средств по должностям/профессиям организации на основе ЕТН (приказ № 767н), результатов СОУТ и имеющейся номенклатуры СИЗ. Укажи наименование СИЗ, норму (количество и срок носки), основание; оформи таблицей.",
            "Приказ Минтруда России от 29.10.2021 № 766н; Приказ Минтруда России от 29.10.2021 № 767н", None, false),
        doc("duty_ppe_list", "Перечень дежурных СИЗ", "СИЗ", "Перечень_дежурных_СИЗ", G_PLAN,
            "Определи и оформи перечень дежурных СИЗ (по видам работ, профессиям, подразделениям), ответственных за их выдачу и учёт, порядок содержания и замены.",
            "Приказ Минтруда России от 29.10.2021 № 766н", None, false),
        doc("medical_contingent", "Контингент работников, подлежащих медицинским осмотрам", "Медосмотры", "Контингент_работников_для_МО", G_PLAN,
            "Составь контингент работников по должностям/профессиям, подлежащих предварительным и периодическим медицинским осмотрам, с периодичностью и вредными факторами (без персональных данных). Оформи таблицей: подразделение, профессия/должность, вредные факторы, периодичность осмотра, психиатрическое освидетельствование.",
            "Приказ Минздрава России от 28.01.2021 № 29н; Приказ Минздрава России от 20.05.2022 № 342н", None, false),
        doc("lna_list", "Перечень локальных нормативных актов по охране труда", "Организационные", "Перечень_ЛНА_по_ОТ", G_PLAN,
            "Сформируй перечень локальных нормативных актов организации по охране труда: наименование, вид, реквизиты утверждения (если не известны — «___»), срок пересмотра, ответственный. Включи положения, программы, инструкции, приказы, планы, журналы и перечни.",
            "ТК РФ, ст. 8, 212; Приказ Минтруда России от 29.10.2021 № 776н", None, false),
    ]
}

/// PiiContext только по реквизитам организации (для восстановления маркеров после ответа LLM).
pub fn profile_pii_context(ent: &Obj) -> PiiContext {
    let p = model::obj(ent.get("profile"));
    let full = model::s(p.get("fullName"));
    let short = model::s(p.get("shortName"));
    let org_full = if full.is_empty() { short.clone() } else { full };
    let org_short = if short.is_empty() { org_full.clone() } else { short };
    let org_address = model::s(p.get("legalAddress"));
    let inn = model::s(p.get("inn")); let kpp = model::s(p.get("kpp")); let ogrn = model::s(p.get("ogrn"));
    let org_req = format!("ИНН {} / КПП {} / ОГРН {}", nonempty(&inn), nonempty(&kpp), nonempty(&ogrn));
    PiiContext {
        org_full, org_short, org_address, org_req, director: model::s(p.get("directorFio")),
        inn, ..Default::default()
    }
}

fn nonempty(s: &str) -> String { if s.trim().is_empty() { "—".into() } else { s.trim().to_string() } }

fn clean(s: &str) -> String { s.replace(['\u{00a0}', '\n', '\r', '\t'], " ").split_whitespace().collect::<Vec<_>>().join(" ") }
fn has_val(raw: &str) -> bool { crate::tags::has_program_value(raw) }
fn norm(s: &str) -> String { clean(s).to_lowercase().replace('ё', "е") }

fn org_block(ent: &Obj, anonymize: bool) -> String {
    let p = model::obj(ent.get("profile"));
    if anonymize {
        "РЕКВИЗИТЫ ОРГАНИЗАЦИИ (обезличены, маркеры в квадратных скобках сохраняй без изменений — они будут восстановлены локально):\n• Полное наименование: [Организация скрыта]\n• Краткое наименование: [Организация]\n• Юридический адрес: [Адрес организации скрыт]\n• ИНН/КПП/ОГРН: [Скрыты]\n• Руководитель: [Руководитель скрыт]\n".into()
    } else {
        let f = |k: &str| nonempty(&model::s(p.get(k)));
        format!("РЕКВИЗИТЫ ОРГАНИЗАЦИИ:\n• Полное наименование: {}\n• Краткое наименование: {}\n• Юридический адрес: {}\n• ИНН / КПП / ОГРН: {} / {} / {}\n• Руководитель: {}\n",
            f("fullName"), f("shortName"), f("legalAddress"), f("inn"), f("kpp"), f("ogrn"), f("directorFio"))
    }
}

fn staffing_summary(ent: &Obj, only_position: Option<&str>) -> String {
    let mut out = String::new();
    let emp_count = store::find_tab_by_module(ent, "employees").map(|t| model::arr(t.get("rows")).iter().filter(|r| !clean(&model::s(r.get("emp_fio"))).is_empty()).count()).unwrap_or(0);
    if let Some(pos) = only_position {
        if let Some(tab) = store::find_tab_by_module(ent, "staffing") {
            let want = norm(pos);
            for rv in model::arr(tab.get("rows")) {
                let r = model::obj(Some(&rv));
                if norm(&model::s(r.get("pos_title"))) != want { continue; }
                out.push_str(&format!("Должность/профессия: {}\nКатегория: {}\nПодразделение: {}\nВредные факторы (вредность): {}\nПериодичность МО: {}\nПсихиатрия (342н): {}\nКласс условий труда: {}\nКарта СОУТ: {}\nКарта рисков: {}\nГарантии: {}\n",
                    pos, nonempty(&clean(&model::s(r.get("pos_category")))), nonempty(&clean(&model::s(r.get("pos_dept")))), nonempty(&clean(&model::s(r.get("pos_factors")))), nonempty(&clean(&model::s(r.get("pos_mo_period")))), nonempty(&clean(&model::s(r.get("pos_psych")))), nonempty(&clean(&model::s(r.get("pos_sout_class")))), nonempty(&clean(&model::s(r.get("pos_sout_card")))), nonempty(&clean(&model::s(r.get("pos_risk_card")))), nonempty(&clean(&model::s(r.get("pos_guarantees"))))));
                break;
            }
        }
        return out;
    }
    out.push_str(&format!("Численность работников в списке: {}\n", emp_count));
    if let Some(tab) = store::find_tab_by_module(ent, "staffing") {
        let mut seen: Vec<String> = Vec::new();
        out.push_str("Штатное расписание (должности/профессии):\n");
        for rv in model::arr(tab.get("rows")) {
            let r = model::obj(Some(&rv));
            let title = clean(&model::s(r.get("pos_title")));
            if title.is_empty() || seen.iter().any(|x| norm(x) == norm(&title)) { continue; }
            seen.push(title.clone());
            out.push_str(&format!("- «{}»; категория: {}; факторы/вредность: {}; периодичность МО: {}; психиатрия: {}; класс условий труда: {}; карта СОУТ: {}; карта рисков: {}; гарантии: {}\n",
                title, nonempty(&clean(&model::s(r.get("pos_category")))), nonempty(&clean(&model::s(r.get("pos_factors")))), nonempty(&clean(&model::s(r.get("pos_mo_period")))), nonempty(&clean(&model::s(r.get("pos_psych")))), nonempty(&clean(&model::s(r.get("pos_sout_class")))), nonempty(&clean(&model::s(r.get("pos_sout_card")))), nonempty(&clean(&model::s(r.get("pos_risk_card")))), nonempty(&clean(&model::s(r.get("pos_guarantees"))))));
        }
        if seen.is_empty() { out.push_str("- (штатное расписание не заполнено — используй типовые должности и оставь уточняемые места)\n"); }
    }
    if let Some(tab) = store::find_tab_by_module(ent, "sout") {
        let recs: Vec<String> = model::arr(tab.get("rows")).iter().filter_map(|rv| {
            let r = rv.as_object()?;
            let n = clean(&model::s(r.get("fac_name")));
            if n.is_empty() { None } else { Some(format!("{} (класс: {}, рабочее место: {}, дата: {})", n, nonempty(&model::s(r.get("fac_class"))), nonempty(&model::s(r.get("fac_workplace"))), nonempty(&model::s(r.get("fac_date"))))) }
        }).collect();
        if !recs.is_empty() { out.push_str(&format!("Записи СОУТ/вредных факторов: {}\n", recs.join("; "))); }
    }
    out
}

fn sanitize_stem(s: &str) -> String { documents::safe_file_name(s).replace(' ', "_") }

fn build_prompt(ent: &Obj, doc_type: &NormDocType, title: &str, year: &str, extra: &str, anonymize: bool, position: Option<&str>) -> String {
    let org = org_block(ent, anonymize);
    let staff = staffing_summary(ent, position);
    let extra_clean = if anonymize { llm::mask_free_text_pii(extra) } else { extra.to_string() };
    let extra_block = if extra_clean.trim().is_empty() { String::new() } else { format!("\nДОПОЛНИТЕЛЬНЫЕ УКАЗАНИЯ РАБОТОДАТЕЛЯ (учти обязательно):\n{}\n", extra_clean.trim()) };
    let answer_rule = if anonymize {
        "Сохраняй маркеры [Организация скрыта], [Организация], [Адрес организации скрыт], [Скрыты], [Руководитель скрыт] в тексте без изменений — они будут восстановлены локально. Не выдумывай реальные наименования и ФИО."
    } else { "Заполни реквизиты организации и руководителя из блока выше; там, где данные не заданы, оставь корректные поля для заполнения (____)." };
    format!(
        "Ты — главный специалист по охране труда и разработчик локальных нормативных актов в Российской Федерации. Подготовь официальный документ «{}» для организации на {} год.\n\n{}\n{}\nТРЕБОВАНИЯ К СОДЕРЖАНИЮ ДОКУМЕНТА:\n{}\n\nНОРМАТИВНАЯ ОСНОВА (ориентируйся на действующее законодательство РФ; не выдумывай статьи и номера, при сомнении формулируй общую ссылку):\n{}\n{}\nПРАВИЛА ОФОРМЛЕНИЯ:\n1. Деловой канцелярский стиль по ГОСТ Р 7.0.97-2016; документ готов к утверждению руководителем.\n2. Начни с наименования документа, места и года утверждения; при необходимости включи грифы «УТВЕРЖДАЮ» / «СОГЛАСОВАНО».\n3. Структурируй разделы, пункты, таблицы (если нужны) — только текстом. Не используй Markdown-разметку и вступления вроде «Вот документ».\n4. {}\n5. Не добавляй персональные данные работников; для поименных списков используй должности и поля для заполнения.\n6. Объём — достаточный для практического применения (как правило, 2–6 страниц).",
        title, year, org, staff, doc_type.requirements, doc_type.legal, extra_block, answer_rule
    )
}

#[derive(Debug, Clone)]
pub struct NormTask {
    pub id: String,
    pub type_id: String,
    pub title: String,
    pub category: String,
    pub file_stem: String,
    pub year: String,
    pub position: String,
    pub prompt: String,
    pub anonymize: bool,
    pub pii: PiiContext,
}

fn positions_for(ent: &Obj, scope: PositionScope) -> Vec<Obj> {
    let tab = match store::find_tab_by_module(ent, "staffing") { Some(t) => t, None => return vec![] };
    let mut out: Vec<Obj> = Vec::new();
    let mut seen: Vec<String> = Vec::new();
    for rv in model::arr(tab.get("rows")) {
        let r = model::obj(Some(&rv));
        let title = clean(&model::s(r.get("pos_title")));
        if title.is_empty() || seen.iter().any(|x| norm(x) == norm(&title)) { continue; }
        match scope {
            PositionScope::Induction => if !has_val(&model::s(r.get("pos_induction_program"))) { continue; },
            PositionScope::Internship => if !has_val(&model::s(r.get("pos_internship_program"))) { continue; },
            PositionScope::Iot | PositionScope::None => {}
        }
        seen.push(title.clone());
        out.push(r);
    }
    out
}

/// Количество должностей, для которых будет создан документ выбранного вида (1 для общеорганизационного).
pub fn positions_count(ent: &Obj, dt: &NormDocType) -> usize {
    if dt.per_position == PositionScope::None { 1 } else { positions_for(ent, dt.per_position).len() }
}

/// Сколько документов будет сформировано по выбранным видам (для счётчика в интерфейсе).
pub fn count_tasks(ent: &Obj, selected_ids: &[String]) -> usize {
    catalog().iter().filter(|d| selected_ids.iter().any(|id| id == d.id)).map(|d| positions_count(ent, d)).sum()
}

/// Собрать задания нормокомплекта по выбранным видам (включая документы по должностям).
pub fn build_tasks(ent: &Obj, selected_ids: &[String], year: &str, extra: &str, anonymize: bool) -> Vec<NormTask> {
    let year = if year.trim().is_empty() { dates::today().format("%Y").to_string() } else { year.trim().to_string() };
    let pii = profile_pii_context(ent);
    let mut tasks = Vec::new();
    for dt in catalog() {
        if !selected_ids.iter().any(|id| id == dt.id) { continue; }
        if dt.per_position == PositionScope::None {
            let title = dt.title.to_string();
            tasks.push(NormTask {
                id: format!("norm:{}", dt.id), type_id: dt.id.into(), title: title.clone(), category: dt.category.into(),
                file_stem: sanitize_stem(dt.file_stem), year: year.clone(), position: String::new(),
                prompt: build_prompt(ent, &dt, &title, &year, extra, anonymize, None), anonymize, pii: pii.clone(),
            });
        } else {
            for pos in positions_for(ent, dt.per_position) {
                let position = clean(&model::s(pos.get("pos_title")));
                let title = dt.title.replace("{position}", &position);
                let stem = dt.file_stem.replace("{position}", &sanitize_stem(&position));
                tasks.push(NormTask {
                    id: format!("norm:{}:{}", dt.id, sanitize_stem(&position)), type_id: dt.id.into(), title: title.clone(), category: dt.category.into(),
                    file_stem: sanitize_stem(&stem), year: year.clone(), position: position.clone(),
                    prompt: build_prompt(ent, &dt, &title, &year, extra, anonymize, Some(&position)), anonymize, pii: pii.clone(),
                });
            }
        }
    }
    tasks
}

/// Сохранить текст нормокомплекта в documents/Нормокомплект/<год>/<категория>/<файл>.docx и в реестр.
pub fn save_normative_document(ent: &mut Obj, data_root: &Path, task: &NormTask, text: &str) -> Result<documents::GeneratedDocInfo, String> {
    let lines: Vec<String> = text.lines().map(|l| l.to_string()).collect();
    let bytes = docx::build_simple_docx(&task.title, &lines).map_err(|e| format!("Ошибка сборки DOCX: {}", e))?;
    let year_dir = documents::safe_file_name(&task.year);
    let cat_dir = documents::safe_file_name(&task.category);
    let dir = data_root.join("documents").join("Нормокомплект").join(&year_dir).join(&cat_dir);
    std::fs::create_dir_all(&dir).map_err(|e| format!("Не удалось создать папку {}: {}", dir.display(), e))?;
    let base = documents::safe_file_name(&task.file_stem);
    let (file_name, full_path) = {
        let mut idx = 1usize;
        loop {
            let name = if idx == 1 { format!("{}.docx", base) } else { format!("{} ({}).docx", base, idx) };
            let p = dir.join(&name);
            if !p.exists() { break (name, p); }
            idx += 1;
        }
    };
    std::fs::write(&full_path, &bytes).map_err(|e| format!("Не удалось записать {}: {}", full_path.display(), e))?;
    let rel = format!("documents/Нормокомплект/{}/{}/{}", year_dir, cat_dir, file_name);
    let category_label = format!("Нормокомплект {}/{}", task.year, task.category);
    let size = bytes.len();
    let id = documents::register_generated_doc(ent, &task.title, &category_label, &file_name, &rel, size, None, "Нормокомплект");
    crate::audit::append_audit(ent, "generate", "", "Нормокомплект", &id, &task.title, &format!("LLM-нормокомплект: сформирован документ {}", rel), vec![
        crate::audit::AuditChange::new("Документ", "", task.title.clone()),
        crate::audit::AuditChange::new("Путь", "", rel.clone()),
    ]);
    Ok(documents::GeneratedDocInfo { id, title: task.title.clone(), file_name, relative_path: rel, full_path, size, category: category_label })
}

#[derive(Debug, Clone)]
pub enum BatchEvent {
    Started { total: usize },
    Progress { done: usize, total: usize, title: String },
    Doc { done: usize, total: usize, task: NormTask, text: Option<String>, error: Option<String>, model: String, rehydrated: usize },
    Finished { done: usize, total: usize, failed: usize },
    Cancelled { done: usize, total: usize, failed: usize },
}

/// Фоновая последовательная генерация нормокомплекта (вызывается в отдельном потоке).
pub fn run_batch(tasks: Vec<NormTask>, cfg: Obj, stop: Arc<AtomicBool>, tx: Sender<BatchEvent>, model_label: String) {
    let total = tasks.len();
    let _ = tx.send(BatchEvent::Started { total });
    let mut failed = 0usize;
    let mut consecutive_failed = 0usize;
    for (i, task) in tasks.into_iter().enumerate() {
        if stop.load(Ordering::SeqCst) {
            let _ = tx.send(BatchEvent::Cancelled { done: i, total, failed });
            return;
        }
        let _ = tx.send(BatchEvent::Progress { done: i, total, title: task.title.clone() });
        match llm::generate_text(&cfg, &task.prompt) {
            Ok(raw) => {
                consecutive_failed = 0;
                let (text, rehydrated) = if task.anonymize { llm::rehydrate_pii(&raw, &task.pii) } else { (raw, 0) };
                let _ = tx.send(BatchEvent::Doc { done: i + 1, total, task, text: Some(text), error: None, model: model_label.clone(), rehydrated });
            }
            Err(e) => {
                failed += 1;
                consecutive_failed += 1;
                let _ = tx.send(BatchEvent::Doc { done: i + 1, total, task, text: None, error: Some(e), model: model_label.clone(), rehydrated: 0 });
                // Два подряд отказа (нет соединения / неверный ключ) — не тратим время на остальные документы.
                if consecutive_failed >= 2 {
                    let _ = tx.send(BatchEvent::Cancelled { done: i + 1, total, failed });
                    return;
                }
            }
        }
    }
    let _ = tx.send(BatchEvent::Finished { done: total, total, failed });
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::catalog::Catalog;
    use crate::store::Store;
    use serde_json::{json, Value};
    use std::io::{Read, Write};
    use std::net::TcpListener;
    use std::sync::mpsc;

    fn open_store(dir: &Path, store: &mut Store) {
        store.update_active_entity(|ent| {
            ent.insert("profile".into(), json!({
                "fullName":"Общество с ограниченной ответственностью «Ромашка»","shortName":"Ромашка",
                "inn":"2400000000","kpp":"240001001","ogrn":"1242400000000","legalAddress":"г. Тестоград, ул. Мира, 1",
                "directorFio":"Иванов Иван Иванович"
            }));
            let pid = { let t = store::find_tab_by_module(ent, "staffing").unwrap(); model::s(t.get("id")) };
            store::find_tab_mut(ent, &pid).unwrap().insert("rows".into(), json!([
                {"id":"p1","pos_title":"Техник по эксплуатации и ремонту оборудования","pos_category":"Рабочий","pos_factors":"9","pos_mo_period":"1 раз в 2 года","pos_psych":"11","pos_sout_class":"3.1","pos_induction_program":"Программа инструктажа техников","pos_internship_program":"Программа стажировки техников"},
                {"id":"p2","pos_title":"Директор","pos_category":"ИТР","pos_factors":"нет","pos_mo_period":"нет","pos_psych":"нет","pos_induction_program":"нет","pos_internship_program":"нет"}
            ]));
        }).unwrap();
    }

    fn mock_llm(n: usize) -> (u16, std::thread::JoinHandle<()>) {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        let handle = std::thread::spawn(move || {
            for _ in 0..n {
                let (mut stream, _) = listener.accept().unwrap();
                stream.set_read_timeout(Some(std::time::Duration::from_secs(5))).ok();
                let mut buf = Vec::new();
                let mut tmp = [0u8; 4096];
                loop {
                    match stream.read(&mut tmp) {
                        Ok(0) => break,
                        Ok(k) => {
                            buf.extend_from_slice(&tmp[..k]);
                            if let Some(pos) = buf.windows(4).position(|w| w == b"\r\n\r\n") {
                                let head = String::from_utf8_lossy(&buf[..pos]).to_lowercase();
                                let len = head.lines().find_map(|l| l.strip_prefix("content-length:")).and_then(|v| v.trim().parse::<usize>().ok()).unwrap_or(0);
                                if buf.len() >= pos + 4 + len { break; }
                            }
                        }
                        Err(_) => break,
                    }
                }
                let body = "{\"choices\":[{\"message\":{\"content\":\"Документ для [Организация] утв. [Руководитель скрыт]. Текст нормокомплекта.\"}}]}";
                let resp = format!("HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}", body.len(), body);
                let _ = stream.write_all(resp.as_bytes());
            }
        });
        (port, handle)
    }

    #[test]
    fn catalog_is_broad_unique_and_tasks_expand_positions() {
        let dir = std::env::temp_dir().join(format!("ot_baza_nk_{}", uuid::Uuid::new_v4().simple()));
        let mut store = Store::open_at(Catalog::load_embedded(), dir.clone()).unwrap();
        open_store(&dir, &mut store);
        let ent = store.active_entity().unwrap();
        let cat = catalog();
        assert!(cat.len() >= 25, "видов документов: {}", cat.len());
        let mut ids: Vec<&str> = cat.iter().map(|d| d.id).collect(); ids.sort(); ids.dedup();
        assert_eq!(ids.len(), cat.len());
        assert!(cat.iter().any(|d| d.default_selected));
        assert!(cat.iter().all(|d| !d.requirements.is_empty() && !d.legal.is_empty()));

        let all_ids: Vec<String> = ["sut", "intro_program", "induction_program", "internship_program", "iot"].iter().map(|s| s.to_string()).collect();
        let tasks = build_tasks(&ent, &all_ids, "2026", "Учти специфику склада", true);
        assert!(tasks.iter().any(|t| t.type_id == "sut" && t.title.contains("СУОТ")));
        assert_eq!(tasks.iter().filter(|t| t.type_id == "iot").count(), 2, "ИОТ по двум должностям");
        assert_eq!(tasks.iter().filter(|t| t.type_id == "induction_program").count(), 1, "только должность с программой инструктажа");
        assert_eq!(tasks.iter().filter(|t| t.type_id == "internship_program").count(), 1);
        let sut = tasks.iter().find(|t| t.type_id == "sut").unwrap();
        assert!(sut.prompt.contains("[Организация скрыта]"));
        assert!(sut.prompt.contains("[Руководитель скрыт]"));
        assert!(!sut.prompt.contains("Ромашка"));
        assert!(!sut.prompt.contains("Иванов Иван Иванович"));
        assert!(sut.prompt.contains("Техник по эксплуатации и ремонту оборудования"));
        let iot = tasks.iter().find(|t| t.type_id == "iot" && t.title.contains("Техник")).unwrap();
        assert!(iot.prompt.contains("Вредные факторы"));
        assert_eq!(iot.file_stem, "ИОТ_Техник_по_эксплуатации_и_ремонту_оборудования");
        let open = build_tasks(&ent, &["sut".to_string()], "2026", "", false);
        assert!(open[0].prompt.contains("Ромашка"));
        assert!(open[0].prompt.contains("Иванов Иван Иванович"));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn batch_with_mock_llm_rehydrates_and_saves_to_registry() {
        let dir = std::env::temp_dir().join(format!("ot_baza_nk_batch_{}", uuid::Uuid::new_v4().simple()));
        let mut store = Store::open_at(Catalog::load_embedded(), dir.clone()).unwrap();
        open_store(&dir, &mut store);
        let ent = store.active_entity().unwrap();
        let tasks = build_tasks(&ent, &["sut".to_string(), "intro_program".to_string()], "2026", "", true);
        assert_eq!(tasks.len(), 2);
        let base_docs = model::arr(ent.get("generatedDocs")).len();
        let base_logs = model::arr(ent.get("llmLogs")).len();
        let (port, handle) = mock_llm(2);
        let mut cfg = serde_json::Map::new();
        cfg.insert("providerId".into(), Value::String("custom_api".into()));
        cfg.insert("endpoint".into(), Value::String(format!("http://127.0.0.1:{}/v1", port)));
        cfg.insert("model".into(), Value::String("mock-model".into()));
        cfg.insert("apiKey".into(), Value::String("test-key".into()));
        cfg.insert("timeoutMs".into(), Value::Number(5000.into()));
        let (tx, rx) = mpsc::channel();
        let stop = Arc::new(AtomicBool::new(false));
        let handle_worker = std::thread::spawn(move || run_batch(tasks, cfg, stop, tx, "Mock: mock-model".into()));
        let mut saved = 0usize;
        let data_root = store.data_root.clone();
        while let Ok(ev) = rx.recv() {
            match ev {
                BatchEvent::Doc { task, text, error, .. } => {
                    assert!(error.is_none(), "{:?}", error);
                    let text = text.unwrap();
                    assert!(text.contains("Ромашка"), "маркер организации восстановлен: {}", text);
                    assert!(text.contains("Иванов Иван Иванович"), "маркер руководителя восстановлен: {}", text);
                    store.update_active_entity(|ent2| {
                        let info = save_normative_document(ent2, &data_root, &task, &text).unwrap();
                        assert!(info.relative_path.starts_with("documents/Нормокомплект/2026/"));
                        assert!(info.full_path.exists());
                        let mut log = serde_json::Map::new();
                        log.insert("id".into(), Value::String(model::new_id("llm")));
                        log.insert("templateName".into(), Value::String(task.title.clone()));
                        log.insert("tabName".into(), Value::String("Нормокомплект".into()));
                        log.insert("fullOutput".into(), Value::String(text.clone()));
                        model::ensure_array_field(ent2, "llmLogs");
                        ent2.get_mut("llmLogs").unwrap().as_array_mut().unwrap().push(Value::Object(log));
                    }).unwrap();
                    saved += 1;
                }
                BatchEvent::Finished { total, failed, .. } => { assert_eq!(total, 2); assert_eq!(failed, 0); break; }
                _ => {}
            }
        }
        handle_worker.join().unwrap();
        handle.join().unwrap();
        assert_eq!(saved, 2);
        let ent = store.active_entity().unwrap();
        assert_eq!(model::arr(ent.get("generatedDocs")).len(), base_docs + 2);
        assert_eq!(model::arr(ent.get("llmLogs")).len(), base_logs + 2);
        assert!(dir.join("documents/Нормокомплект/2026/Положения/Положение_СУОТ.docx").exists());
        assert!(dir.join("documents/Нормокомплект/2026/Программы/Программа_вводного_инструктажа.docx").exists());
        let _ = std::fs::remove_dir_all(&dir);
    }
}
