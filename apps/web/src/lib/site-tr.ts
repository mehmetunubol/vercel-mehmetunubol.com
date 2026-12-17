import type { EducationItem, ExperienceItem } from "./site";

/**
 * Turkish copy of the homepage content. `site.ts` stays the single source of
 * truth for *what* is on the CV (companies, dates, tech, links); this file only
 * holds the Turkish wording, keyed by the English item it translates
 * (company name, degree, project name). `getSite("tr")` in `i18n.ts` merges it.
 * An item with no Turkish entry falls back to its English text, so when you add
 * or change something in `site.ts`, add the Turkish wording here too.
 *
 * Kept in English on purpose: role titles, tech/tool names, certificate names.
 */
export const siteTr = {
  title: "Backend Mühendisi",
  tagline: "Node.js · TypeScript · Yapay Zekâ/LLM Uygulamaları",
  summary:
    "Telekom, uydu, otomotiv ve SaaS platformlarında dağıtık sistemler geliştiren, 10 yılı aşkın deneyime sahip bir backend mühendisiyim. En son, milyonlarca kullanıcısı olan canlı bir platform için Node.js, TypeScript, Kafka, NATS ve ClickHouse ile olay güdümlü (event-driven) mikroservisler geliştirdim. Eski sistemleri modernize etme, bulut tabanlı mikroservis geçişlerine liderlik etme ve büyük ölçekli performans testleri yürütme konusunda deneyimliyim. Anthropic API ile LLM tabanlı uygulamalar geliştiriyor, her gün yapay zekâ destekli geliştirme araçlarıyla (Claude Code, Cursor) çalışıyorum. Bu backend birikimini LLM üzerine kurulu ürünlere taşımak istiyorum: ajan iş akışları, veri hatları ve değerlendirme (evaluation).",
  availability:
    "Hemen başlayabilirim · Uzaktan veya hibrit rollere açığım · Gerekirse taşınabilirim",
  /** Same order as `site.stats`. */
  statLabels: [
    "yıl backend ve dağıtık sistem deneyimi",
    "kullanıcı: en son geliştirdiğim canlı tüketici platformunda",
    "sektör: telekom, uydu, otomotiv ve SaaS",
  ],
  /** Keyed by the English nav label. */
  nav: {
    About: "Hakkımda",
    Experience: "Deneyim",
    Skills: "Yetenekler",
    Projects: "Projeler",
    Blog: "Blog",
    Contact: "İletişim",
  } as Record<string, string>,
  /** Keyed by the English skill-group label; the skills themselves stay as-is. */
  skillGroups: {
    "AI & LLM": "Yapay Zekâ & LLM",
    Languages: "Programlama Dilleri",
    Backend: "Backend",
    Frontend: "Frontend",
    Databases: "Veritabanları",
    "Testing & QA": "Test & QA",
    "DevOps & Observability": "DevOps & Gözlemlenebilirlik",
    Cloud: "Bulut",
    Architecture: "Mimari",
    Tools: "Araçlar",
  } as Record<string, string>,
  languages: ["İngilizce — Profesyonel çalışma yeterliliği (B2+)", "Türkçe — Ana dil"],
  /** Keyed by company name. */
  experience: {
    DeparSoft: {
      period: "Eki 2026 — Halen",
      location: "Uzaktan",
      tag: "Yarı Zamanlı Sözleşme",
      summary:
        "Bir telekom operatörünün sinyalleşme trafiği hattı için entegrasyon testi ve gözlemlenebilirlik geçişi.",
      highlights: [
        "Bir telekom operatörünün, Rust ile yazılmış bir paket analizörü ile Go depolama ve sorgu servislerinden oluşan sinyalleşme trafiği hattında (Diameter, GTPv2, DNS, TCAP/MAP) yarı zamanlı sözleşmeyle çalışıyorum.",
        "Tüm hattı kayıtlı trafik verileriyle yerelde çalıştıran uçtan uca entegrasyon test altyapısını (Python, pytest, Docker Compose) kurdum; sözleşme (contract) testleri ve KPI kontrolleri dahil.",
        "Elasticsearch'ten Coralogix'e gözlemlenebilirlik geçişinin test ve uygulamasına liderlik ettim; mevcut arayüzün hiç değişmeden çalışmasını sağlayan, Go ile yazılmış bir sorgu çevirici geliştirdim.",
      ],
    },
    Brainrocket: {
      period: "Şub 2026 — Ara 2026",
      location: "Uzaktan",
      summary:
        "Milyonlarca kullanıcısı olan canlı bir tüketici platformu için olay güdümlü backend mikroservisleri.",
      highlights: [
        "Milyonlarca kullanıcısı olan canlı bir tüketici platformu için Node.js, TypeScript, Kafka, NATS ve ClickHouse ile backend mikroservisleri geliştirdim.",
        "Mevcut uygulama ve servisleri, doğrudan canlı üretim sistemi üzerinde çalışarak birçok küresel pazarın regülasyon ve lisans gereksinimlerine uyarladım.",
        "Product Owner ve Tech Lead'lerle yakın iş birliği içinde, özellikleri gereksinim toplamadan çözüm tasarımına ve geliştirmeye kadar uçtan uca yürüttüm.",
        "Geliştirmeyi hızlandırmak ve kod kalitesini artırmak için Claude ile yapay zekâ destekli kodlama kullandım.",
      ],
    },
    "OSF Digital": {
      period: "2020 — Şub 2026",
      location: "Uzaktan · Türkiye",
      summary:
        "Eski telekom / uydu platformlarının modernizasyonu ve bulut tabanlı geçişlerin liderliği.",
      highlights: [
        "Eski Perl/C++ API'lerini Node.js'e (LoopBack) taşıyarak eski altyapının bakım yükünü azalttım.",
        "Daha iyi kullanılabilirlik ve performans için AngularJS ön yüz bileşenlerini modernize ettim.",
        "API geçiş stratejisine liderlik ettim, frontend ve backend entegrasyonunu koordine ettim.",
        "QA doğrulamasında kullanılan birim ve entegrasyon test altyapılarını kurdum.",
        "Bulut kaynak kullanımını optimize ettim ve zaman serisi veritabanı performansını iyileştirdim.",
        "Canlı sorunları doğrudan müşterilerin üretim ortamlarında ayıkladım.",
        "Servisleri kontrol eden ve izleyen Python betikleriyle özel Linux/systemd servis kümelemesi işlettim.",
        "Uydulardan, terminallerden ve diğer sistemlerden (beam, site, map) canlı veri alıp API istekleri için zaman serisi veritabanına yazan, Kafka tabanlı ve Docker'laştırılmış bir bulut bileşeni geliştirdim.",
        "JMeter, Python, Node.js ve Jenkins ile büyük ölçekli performans testlerine liderlik ettim; metrikleri InfluxDB/TICK stack üzerinden raporladım.",
        "Cihaz raporlamasını taklit eden C++ süreçlerinden oluşan bir veri simülatörü ve veritabanlarından veri çekip yapılandırma (opt/JSON) dosyaları üreten Python ve Shell araçları geliştirdim. Simülasyonları, her birinde 60 simülatör süreci çalışan 5 sanal makinede yürüttüm.",
      ],
    },
    "Ruut Tech": {
      location: "Uzaktan",
      tag: "Serbest",
      summary: "LED ekran yönetim panelleri için IoT mikroservisleri (girişim).",
      highlights: [
        "LED ekran yönetim panelleri için mevcut bir IoT mikroservis mimarisinde yeni özelliklerin geliştirilmesine katkı sağladım.",
        "Google Cloud'da Docker ile konteynerleştirilmiş, Kubernetes üzerinde bir API Gateway arkasında gRPC ile haberleşen Node.js backend servisleri geliştirdim.",
        "Kullanıcılar, cüzdanlar, yazar kasa, kuponlar, bildirimler, konumlar, reklamverenler ve IoT ekran yönetimini kapsayan 15 alan servisini geliştirdim ve sürdürdüm.",
      ],
    },
    Quadified: {
      location: "Uzaktan",
      tag: "Serbest",
      summary: "Telekom sektöründe mobil cihaz testleri için uzaktan otomasyon platformu.",
      highlights: [
        "Telekom sektöründe mobil cihaz testleri için uzaktan bir otomasyon platformuna katkı sağladım.",
        "React kullanıcı arayüzünü ve Appium ile cihaz soyutlama katmanı içeren Java sunucusunu geliştirdim; iş akışlarını Selenium ve UIAutomator ile otomatikleştirdim.",
        "Cihazlar arası arama ve SMS etkileşimleri dahil, birden çok cihazın yer aldığı karmaşık test akışlarını otomatikleştirdim.",
        "Test çalıştırmalarını planlama, listeleme ve raporlama için panel işlevleri geliştirdim.",
      ],
    },
    "Redpine Software": {
      summary: "Araç içi sistemler için ECU seviyesinde özellikler.",
      highlights: [
        "Araç içi sistemler için ECU seviyesinde özellikler ve yamalar geliştirdim.",
        "Gömülü Linux ortamları için C bileşenleri geliştirip Node.js servisleriyle entegre ettim.",
      ],
    },
    "Depar Teknoloji": {
      summary: "Telekom SMS altyapısı, portallar ve raporlama panelleri.",
      highlights: [
        "SMS altyapısı için C tabanlı telekom modülleri ve Java/Perl web portalları geliştirdim ve sürdürdüm.",
        "SMS trafik raporlama, cihaz yapılandırma ve sürüm otomasyonu için portallar geliştirdim; SMS altyapısının performansını ve izlenmesini iyileştirdim.",
      ],
    },
    Aselsan: {
      role: "Stajyer",
      period: "Tem 2015",
      summary: "REHİS'te (Sistem Üretim) yaz stajı.",
    },
  } as Record<string, Partial<ExperienceItem>>,
  /** Keyed by the English degree. */
  education: {
    "M.Sc., Computer Engineering": {
      school: "İzmir Yüksek Teknoloji Enstitüsü",
      degree: "Yüksek Lisans, Bilgisayar Mühendisliği",
      note: "Tamamlanmadı — ilk yılın ardından ayrıldım",
    },
    "B.Sc., Electronics & Communication Engineering": {
      school: "İzmir Yüksek Teknoloji Enstitüsü",
      degree: "Lisans, Elektronik ve Haberleşme Mühendisliği",
    },
  } as Record<string, Partial<EducationItem>>,
  /** Project descriptions, keyed by project name. Names stay as they are. */
  projects: {
    Commoboard:
      "Büyük bir WhatsApp grubunda örgütlenen hobi toplulukları için white-label bir pano. Sohbet WhatsApp'ta kalır; etkinlikler, katılım bildirimleri, duyurular, anketler ve topluluk kuralları topluluğun kendi markalı web uygulamasında yer alır; yerel iOS/Android uygulaması da yolda. Alt alan adlarında ya da topluluğun kendi alan adında çok kiracılı (multi-tenant) yapı, yalnızca isimle katılım, karayolu rotalı etkinlik haritaları, yüklenebilir PWA, Türkçe/İngilizce arayüz ve paketler, fiyatlandırma ve kullanım için bir platform paneli. Canlı demolar: demo-motosiklet.commoboard.com ve demo-kosu.commoboard.com.",
    "Gmail-to-Sheets Accounting Assistant":
      "Muhasebe e-postalarından Claude ile yapılandırılmış veri çıkarır ve Google Sheets'e kaydeder.",
    "Income Idea Validator":
      "İş fikirlerini talep, rekabet ve doygunluk açısından puanlayıp devam, dikkat ya da dur sinyali veren, yeniden kullanılabilir bir Claude skill'i olarak paketlenmiş aşamalı bir LLM iş akışı.",
    "Casual Games Portfolio":
      "Prosedürel çizim ve ortak oyuncu profilleri içeren çok oyunlu bir PWA; belgelenmiş bir CLAUDE.md ve skill kurulumuyla Claude Code kullanılarak geliştirildi.",
    "Personal Website Monorepo":
      "Bu site: tutarlı yapay zekâ destekli iskele kurulumu için Cursor kuralları olan, çok uygulamalı bir Turborepo monorepo; her destinasyon için farklı bir sayfa düzeni üreten bir seyahat rehberi prototipi de içeriyor.",
    "Job Application Helper":
      "Kişisel iş arama asistanı: Greenhouse/Lever panolarından, toplayıcı sitelerden ve LinkedIn kayıtlı aramalarından ilanları çeker, yapılandırılabilir bir anahtar kelime listesine göre filtreler, eşleşmeleri Gemini ile CV'me göre puanlar, ön yazı taslakları hazırlar ve her başvuruyu bir kanban panosunda takip eder. Tasarım gereği otomatik başvuru yapmaz.",
    Checklist:
      "Kişisel aylık muhasebe aracı: alan bazında yapılandırılabilir varsayılanları olan tekrarlayan kontrol listeleri, fiş yükleme ve tek tıkla yazdırılabilir aylık özet. Veritabanı yok; tüm değerler ve dosyalar kendi Google Drive'ımda duruyor.",
    Petsitter:
      "Ücretli reklam olmadan 100'den fazla organik kullanıcıya ulaşan bir evcil hayvan bakıcılığı pazaryeri. React ön yüz, monorepo içinde Node.js mikroservisleri, Angular yönetim paneli ve Go ile yazılmış bir olay yöneticisi; Google Cloud Run üzerinde çalışıyor.",
    Weatherugo:
      "Hava durumu verisine göre aktivite ve kıyafet önerileri; öneriler Genkit ve Gemini ile yapay zekâ tarafından üretiliyor.",
    "Employee Management System":
      "Personel devam takibi için fiziksel cihaz entegrasyonu olan, MSSQL kullanan full-stack MERN uygulaması.",
    "Android Test Automation":
      "Çoklu cihaz orkestrasyonuyla otomatik cihaz testi için Spring Boot + Appium + React platformu.",
    "E-commerce Platform":
      "Ürünler, kategoriler, yorumlar, e-posta takibi ve ödemeler içeren, tam özellikli bir Laravel/PHP mağaza.",
    "yt-note-agent":
      "Bir YouTube videosunu yazıya döken (yt-dlp + Whisper), yapay zekâ ile özetleyen ve sonucu bu sitenin Blog'unda (İngilizce) kategorili bir yazı olarak yayımlayan bir iş hattı; gerektiğinde diyagramlarla birlikte.",
  } as Record<string, string>,
  /** Keyed by the English social label. */
  socials: {
    Email: "E-posta",
    LinkedIn: "LinkedIn",
  } as Record<string, string>,
};
