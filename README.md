# محطة الرسم — المرحلة 1 (البيانات)

## التشغيل على Windows (Python 3.10 أو أحدث)

```
python -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt
pytest
uvicorn app:app --reload
```

افتح http://127.0.0.1:8000/docs لرفع الملفات وتجربة الطلبات.

## تصدير البيانات من MetaTrader 5
من View ثم Symbols ثم تبويب Bars: اختر الرمز والإطار M1 ثم Request ثم Export Bars.

## ملاحظات
- `tz=broker_eu` هو الافتراضي (UTC+2 شتاءً و+3 صيفاً بمواعيد أوروبا). و`ny7` متاح لوسطاء توقيت نيويورك.
- عند تغيير `tz` احذف `market.db` وأعد الاستيراد.
- الشمعة اليومية وشمعة 4 ساعات تبدأ حسب UTC، فقد تختلف عن شموع الوسيط.
- قائمة الفجوات قد تتضمن العطل الرسمية.
