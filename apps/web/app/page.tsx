import Link from "next/link";
import {
  ArrowRight,
  Bot,
  CheckSquare2,
  FileOutput,
  Image as ImageIcon,
  Plus,
  Sparkles,
  Upload,
  UserRound,
  Waypoints
} from "lucide-react";
import { ProductPage } from "@/components/app-shell";

const flow = [
  { label: "理解 Brief", meta: "项目 PM", icon: Upload, tone: "blue" },
  { label: "视觉需求整理", meta: "策划师 A", icon: ImageIcon, tone: "lilac" },
  { label: "图片生成", meta: "设计师 A", icon: Sparkles, tone: "mint" },
  { label: "阶段汇报", meta: "项目 PM", icon: Bot, tone: "mint" },
  { label: "人工确认", meta: "由你完成", icon: UserRound, tone: "peach" },
  { label: "正式交付", meta: "执行经理", icon: CheckSquare2, tone: "blue" }
] as const;

export default function HomePage() {
  return (
    <ProductPage>
      <div className="home-studio-page">
        <section className="studio-page-heading">
          <div>
            <p className="studio-kicker">AGENTHUB · AI PROJECT OPERATIONS</p>
            <h1>项目总览 <b>/</b> 团队工作台</h1>
            <p>像组建真实团队一样配置员工、安排工作流，并在同一个空间查看执行与交付。</p>
          </div>
          <div className="studio-page-actions">
            <span className="studio-online-pill"><i /> 5 位员工可调度</span>
            <Link className="reference-primary" href="/projects/new"><Plus size={17} /> 新建项目</Link>
          </div>
        </section>

        <section className="home-workflow-board surface">
          <header>
            <div><Waypoints size={20} /><h2>从 Brief 到正式交付</h2></div>
            <Link href="/projects">打开项目工作台 <ArrowRight size={16} /></Link>
          </header>
          <p className="home-board-intro">每一个节点都会调用指定员工与模型真实执行，上一环节成果自动进入下一环节。</p>
          <div className="home-flow-preview" aria-label="项目工作流预览">
            {flow.map(({ label, meta, icon: Icon, tone }, index) => (
              <div className="home-flow-step" key={label}>
                <article>
                  <span className="home-flow-index">0{index + 1}</span>
                  <i className={`home-flow-icon tone-${tone}`}><Icon size={22} /></i>
                  <strong>{label}</strong>
                  <small>{meta}</small>
                </article>
                {index < flow.length - 1 && <span className="home-flow-link"><i /><ArrowRight size={14} /></span>}
              </div>
            ))}
          </div>
          <div className="home-board-principles">
            <div><Waypoints size={21} /><span><strong>流程可配置</strong><small>节点、员工和模型均可指定</small></span></div>
            <div><UserRound size={21} /><span><strong>人机协同</strong><small>关键环节由你确认后继续</small></span></div>
            <div><FileOutput size={21} /><span><strong>成果可追溯</strong><small>保留版本、来源与执行记录</small></span></div>
          </div>
        </section>

        <section className="home-studio-lower">
          <article className="home-brief-entry surface">
            <span className="studio-icon-tile"><Upload size={20} /></span>
            <div><h2>从一份 Brief 开始</h2><p>粘贴项目目标，或上传 PDF、Office、图片等资料，PM 会在统一解析后组建团队并生成可执行工作计划。</p></div>
            <Link href="/projects/new">描述你的项目目标、受众与交付物… <ArrowRight size={18} /></Link>
          </article>
          <article className="home-manager-card surface">
            <span><Sparkles size={22} /></span>
            <div><p>PROJECT MANAGER ONLINE</p><h2>项目 PM 已就绪</h2><small>负责理解需求、组建团队、接收汇报与推动关键决策。</small></div>
            <Link href="/employees">查看团队</Link>
          </article>
        </section>
      </div>
    </ProductPage>
  );
}
