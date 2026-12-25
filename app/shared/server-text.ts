/**
 * The server writes its messages in English. This is their Armenian and Russian wording, for the ones a student or a
 * visitor can run into (staff screens are English only). A message that is not listed stays as the server sent it.
 * Needs a native speaker's review.
 */
const TEXT: Record<string, [hy: string, ru: string]> = {
  "Incorrect email or password": ["Սխալ էլ. հասցե կամ գաղտնաբառ", "Неверный email или пароль"],
  "Too many attempts. Please wait a few minutes or reset your password.": [
    "Չափազանց շատ փորձեր։ Սպասեք մի քանի րոպե կամ վերականգնեք գաղտնաբառը։",
    "Слишком много попыток. Подождите несколько минут или сбросьте пароль.",
  ],
  "Please log in": ["Խնդրում ենք մուտք գործել", "Пожалуйста, войдите"],
  "You were signed out because your account was opened on another device.": [
    "Դուք դուրս եք եկել, քանի որ ձեր հաշիվը բացվել է այլ սարքում։",
    "Вы вышли из системы, потому что ваш аккаунт открыли на другом устройстве.",
  ],
  "This account is inactive. Please contact your administrator.": [
    "Այս հաշիվն ակտիվ չէ։ Դիմեք ադմինիստրատորին։",
    "Этот аккаунт отключён. Обратитесь к администратору.",
  ],
  "Your account is not activated yet. Open the invitation email and use “I have an invitation code”.": [
    "Ձեր հաշիվը դեռ ակտիվացված չէ։ Բացեք հրավերի նամակը և օգտագործեք հրավերի կոդը։",
    "Ваш аккаунт ещё не активирован. Откройте письмо с приглашением и введите код.",
  ],
  "A code was just sent. Please wait about 30 seconds before requesting another.": [
    "Կոդը հենց նոր ուղարկվել է։ Նորը խնդրելուց առաջ սպասեք մոտ 30 վայրկյան։",
    "Код только что отправлен. Подождите около 30 секунд перед новым запросом.",
  ],
  "That code is not correct or has expired. Check the email and the code, or ask your administrator to send a new one.":
    [
      "Կոդը սխալ է կամ ժամկետանց։ Ստուգեք էլ. հասցեն և կոդը կամ խնդրեք ադմինիստրատորին նորն ուղարկել։",
      "Код неверен или устарел. Проверьте email и код или попросите администратора прислать новый.",
    ],
  "That code is not correct. Check the email and try again.": [
    "Կոդը սխալ է։ Ստուգեք նամակը և կրկին փորձեք։",
    "Неверный код. Проверьте письмо и попробуйте ещё раз.",
  ],
  "This code has expired. Ask for a new one.": [
    "Կոդի ժամկետն անցել է։ Խնդրեք նորը։",
    "Срок кода истёк. Запросите новый.",
  ],
  "This code is not valid any more. Ask for a new one.": [
    "Այս կոդն այլևս վավեր չէ։ Խնդրեք նորը։",
    "Этот код больше не действует. Запросите новый.",
  ],
  "Too many wrong attempts. Ask for a new code.": [
    "Չափազանց շատ սխալ փորձեր։ Խնդրեք նոր կոդ։",
    "Слишком много неверных попыток. Запросите новый код.",
  ],
  "Please confirm that you agree to the academy terms to continue": [
    "Շարունակելու համար հաստատեք, որ համաձայն եք ակադեմիայի պայմաններին",
    "Чтобы продолжить, подтвердите согласие с условиями академии",
  ],
  "The password must be at least 8 characters": [
    "Գաղտնաբառը պետք է ունենա առնվազն 8 նիշ",
    "Пароль должен быть не короче 8 символов",
  ],
  "The password is too long": ["Գաղտնաբառը չափազանց երկար է", "Пароль слишком длинный"],
  "Use letters and at least one number": [
    "Օգտագործեք տառեր և առնվազն մեկ թիվ",
    "Используйте буквы и хотя бы одну цифру",
  ],
  "Your current password is incorrect": ["Ներկայիս գաղտնաբառը սխալ է", "Текущий пароль неверен"],
  "Please enter a valid email address": ["Մուտքագրեք վավեր էլ. հասցե", "Введите действительный email"],
  "Please enter your full name": ["Մուտքագրեք ձեր անուն ազգանունը", "Введите имя и фамилию"],
  "Please enter the full name": ["Մուտքագրեք անուն ազգանունը", "Введите имя и фамилию"],
  "This email is already registered": ["Այս էլ. հասցեն արդեն գրանցված է", "Этот email уже зарегистрирован"],
  "This email is already used by someone else": [
    "Այս էլ. հասցեն օգտագործում է ուրիշը",
    "Этот email уже использует другой человек",
  ],
  "Phone number looks incorrect. Example: +1 555 010 1234": [
    "Ստուգեք հեռախոսահամարը։ Օրինակ՝ +1 555 010 1234",
    "Проверьте номер телефона. Пример: +1 555 010 1234",
  ],
  "Please add a phone number. Your teachers use it for lesson reminders": [
    "Ավելացրեք հեռախոսահամար։ Ուսուցիչներն այն օգտագործում են դասերի հիշեցումների համար",
    "Добавьте номер телефона. Преподаватели используют его для напоминаний о занятиях",
  ],
  "Parent email looks incorrect": ["Ստուգեք ծնողի էլ. հասցեն", "Проверьте email родителя"],
  "Parent or guardian email looks incorrect": ["Ստուգեք ծնողի էլ. հասցեն", "Проверьте email родителя"],
  "The name is too long": ["Անունը չափազանց երկար է", "Имя слишком длинное"],
  "Not allowed": ["Թույլատրված չէ", "Недоступно"],
  "Not found": ["Չի գտնվել", "Не найдено"],
  "The request was not understood.": ["Հարցումը չհաջողվեց մշակել։", "Не удалось обработать запрос."],
  "Ask your teacher for access first": [
    "Նախ խնդրեք ուսուցչից մուտքի թույլտվություն",
    "Сначала попросите доступ у преподавателя",
  ],
  "Open an account to get access to more tests": [
    "Ավելի շատ թեստերի համար բացեք հաշիվ",
    "Чтобы открыть другие тесты, заведите аккаунт",
  ],
  "This book has not been shared with you": ["Այս գիրքը ձեզ հասանելի չէ", "Эта книга вам не открыта"],
  "Books can be read here but not downloaded": [
    "Գրքերը կարելի է կարդալ այստեղ, բայց ոչ ներբեռնել",
    "Книги можно читать здесь, но не скачивать",
  ],
  "This recording has not been shared with you": ["Այս տեսագրությունը ձեզ հասանելի չէ", "Эта запись вам не открыта"],
  "Book not found": ["Գիրքը չի գտնվել", "Книга не найдена"],
  "Recording not found": ["Տեսագրությունը չի գտնվել", "Запись не найдена"],
  "Test not found": ["Թեստը չի գտնվել", "Тест не найден"],
  "Question not found": ["Հարցը չի գտնվել", "Вопрос не найден"],
  "Bank not found": ["Հարցաշարը չի գտնվել", "Банк вопросов не найден"],
  "Assignment not found": ["Առաջադրանքը չի գտնվել", "Задание не найдено"],
  "Chat not found": ["Զրույցը չի գտնվել", "Чат не найден"],
  "Conversation not found": ["Զրույցը չի գտնվել", "Чат не найден"],
  "Enter a valid answer": ["Մուտքագրեք վավեր պատասխան", "Введите корректный ответ"],
  "This module is already submitted": ["Այս մոդուլն արդեն ուղարկված է", "Этот модуль уже отправлен"],
  "Question is not in the current module": ["Հարցը ընթացիկ մոդուլում չէ", "Этого вопроса нет в текущем модуле"],
  "Choose at least one module": ["Ընտրեք առնվազն մեկ մոդուլ", "Выберите хотя бы один модуль"],
  "Write a message first": ["Նախ գրեք հաղորդագրությունը", "Сначала напишите сообщение"],
  "That message is too long": ["Հաղորդագրությունը չափազանց երկար է", "Сообщение слишком длинное"],
  "This message was deleted": ["Այս հաղորդագրությունը ջնջվել է", "Это сообщение удалено"],
  "You can only delete your own messages": [
    "Կարող եք ջնջել միայն ձեր հաղորդագրությունները",
    "Удалять можно только свои сообщения",
  ],
  "Files can be up to 25 MB": ["Ֆայլը կարող է լինել մինչև 25 ՄԲ", "Файл может быть не больше 25 МБ"],
  "That file is empty": ["Ֆայլը դատարկ է", "Файл пуст"],
  "This type of file cannot be sent": ["Այս տեսակի ֆայլ հնարավոր չէ ուղարկել", "Файлы этого типа отправить нельзя"],
  "In a questions session you can send screenshots (PNG or JPG) only": [
    "Հարցերի զրույցում կարելի է ուղարկել միայն սքրինշոթներ (PNG կամ JPG)",
    "В чате с вопросами можно отправлять только скриншоты (PNG или JPG)",
  ],
  "This is a questions session: send a screenshot of your question.": [
    "Սա հարցերի զրույց է. ուղարկեք ձեր հարցի սքրինշոթը։",
    "Это чат с вопросами: отправьте скриншот вопроса.",
  ],
  "This chat is read-only because an account is inactive or no longer connected": [
    "Այս զրույցը միայն կարդալու է, քանի որ հաշիվներից մեկն ակտիվ չէ կամ այլևս կապված չէ",
    "Чат только для чтения: один из аккаунтов отключён или больше не связан",
  ],
  "This conversation is read-only because an account is inactive": [
    "Այս զրույցը միայն կարդալու է, քանի որ հաշիվներից մեկն ակտիվ չէ",
    "Чат только для чтения: один из аккаунтов отключён",
  ],
  "You are no longer connected with this person": [
    "Դուք այլևս կապված չեք այս անձի հետ",
    "Вы больше не связаны с этим человеком",
  ],
  "You are not part of this chat": ["Դուք այս զրույցի մասնակից չեք", "Вы не участвуете в этом чате"],
  "This conversation is not yours": ["Այս զրույցը ձերը չէ", "Это не ваш чат"],
  "Direct chats cannot be left": ["Անձնական զրույցից հնարավոր չէ դուրս գալ", "Из личного чата выйти нельзя"],
  "This device cannot receive notifications": [
    "Այս սարքը չի կարող ծանուցումներ ստանալ",
    "Это устройство не может получать уведомления",
  ],
};

export function serverText(message: string, lang: string): string {
  const found = TEXT[message];
  if (!found) return message;
  return lang === "hy" ? found[0] : lang === "ru" ? found[1] : message;
}
