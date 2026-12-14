// An isolated, editable example. No external library is opened or synchronized.
export function example() {
    const nodes = [], assertions = [], supports = [];
    let field;
    function note(id,title,kind,tags,markdown,anchor) {
        const facets = {field:[field],kind:[kind],tags:tags.split(' ')};
        const statements = anchor ? [{id,versionId:id+'-1',anchor,facets}] : [];
        nodes.push({id,title,facets,markdown,statements});
    }
    function link(subject,predicate,object,basis,conditions=[]) {
        assertions.push({id: 'a'+(assertions.length+1), subject,predicate,object,basis,conditions,weight:1,confidence:1});
    }
    const s = String.raw;
    field='调和分析';
    note('fourier','傅里叶变换','定义','频域 积分变换',s`傅里叶变换将信号分解为不同频率的复指数分量。每个分量的模和辐角分别记录振幅与相位信息。

## 定义

对 $f \in L^1(\mathbb{R})$，采用角频率 $\omega$，定义

$$
\widehat f(\omega)=\int_{-\infty}^{\infty} f(t)\,e^{-i\omega t}\,dt
$$

其中 $t$ 是时间，$\omega$ 是角频率。指数中的负号规定了正变换的方向。

## 逆变换

若 $\widehat f$ 也绝对可积，在 $f$ 的连续点有

$$
f(t)=\frac{1}{2\pi}\int_{\mathbb R}\widehat f(\omega)e^{i\omega t}\,d\omega
$$

## 性质

- **线性**　变换保持线性组合。
- **平移**　时域平移对应频域中的相位因子。
- **卷积**　见 [[convolution|卷积定理]]。
- **能量**　见 [[plancherel|普朗歇尔定理]]。

对周期函数，先从 [[series|傅里叶级数]] 理解离散频率。`);
    note('series','傅里叶级数','方法','周期 正交展开',s`把周期为 $2\pi$ 的平方可积函数按正交基展开。下面的等式按 $L^2$ 收敛理解。

$$f(t)=\sum_{n\in\mathbb Z} c_n e^{int}$$

## 系数

$$c_n=\frac{1}{2\pi}\int_{-\pi}^{\pi} f(t)e^{-int}\,dt$$

复指数的[[orthogonal|正交性]]使不同频率的系数可以分别求出。`);
    note('convolution','卷积定理','定理','频域 积分变换',s`若 $f,g\in L^1(\mathbb R)$，则

$$\widehat{f*g}=\widehat f\;\widehat g.$$

## 推导

将 [[conv|卷积]] 代入 [[fourier#定义|傅里叶变换的定义]]。绝对可积允许交换积分次序。令 $u=t-s$，利用

$$ e^{-i\omega(u+s)}=e^{-i\omega u} e^{-i\omega s} $$

即可把二重积分拆为两个独立的积分。`);
    note('plancherel','普朗歇尔定理','定理','能量 等距',s`采用 [[fourier|角频率约定]]，傅里叶变换在平方可积函数空间的延拓满足

$$\int_{\mathbb R}|f(t)|^2 dt=\frac{1}{2\pi}\int_{\mathbb R}|\widehat f(\omega)|^2d\omega.$$

因此，频域可以完整保留信号的总能量。`);
    note('spectral','频移性质','定理','频域 调制',s`设 $g(t)=e^{i\omega_0 t} f(t)$，则

$$\widehat g(\omega)=\widehat f(\omega-\omega_0).$$

把调制因子并入变换核的指数即可。`);
    note('derivative','微分性质','定理','频域 微分',s`对施瓦茨函数分部积分，边界项为零。

$$\widehat{f'}(\omega)=i\omega\widehat f(\omega)$$

重复应用可将二阶导数转化为乘数 $-\omega^2$。`);
    note('gaussian','高斯函数','例子','频域 高斯',s`给定 $a>0$，$f(t)=e^{-at^2}$ 满足 $f'=-2atf$。变换后解一阶方程，用高斯积分确定常数。

$$\widehat f(\omega)=\sqrt{\pi/a}\;e^{-\omega^2/(4a)}$$`);
    field='数学基础';
    note('euler','欧拉公式','恒等式','复数 指数',s`对实数 $\theta$，复指数可写作

$$e^{i\theta}=\cos\theta+i\sin\theta.$$

将指数的绝对收敛幂级数按奇偶次幂分组即可得到此式。`);
    note('integrable','绝对可积','定义','积分 函数空间',s`可测函数 $f$ 绝对可积，是指

$$\int_{\mathbb R}|f(t)|\,dt<\infty.$$

乘上模为一的复指数不改变这个积分。`);
    note('orthogonal','正交性','定义','内积 函数空间',s`内积为零的两个向量称为正交向量。对相异整数 $m,n$，

$$\int_{-\pi}^{\pi} e^{i(m-n)t}dt=0.$$`);
    note('inner','内积空间','定义','内积 线性代数',s`复内积空间带有正定、共轭对称的半双线性型。这里取第二个变量线性。

$$\langle f,g\rangle=\int_{\mathbb R}\overline{f(t)}g(t)\,dt$$`);
    note('conv','卷积','定义','积分 平移',s`对绝对可积函数，下面的表达式几乎处处有定义。

$$(f*g)(t)=\int_{\mathbb R} f(s)g(t-s)\,ds$$`);
    note('parts','分部积分','方法','积分 微分',s`对闭区间上的连续可微函数，积分乘法求导公式得到

$$\int_a^b u v'\,dt=[uv]_a^b-\int_a^b u'v\,dt.$$`);
    note('linear','线性算子','定义','线性代数 叠加',s`算子 $T$ 保持加法与数乘时称为线性算子。

$$T(af+bg)=aT(f)+bT(g)$$`);
    field='波动与信号';
    note('wave','波动方程','方程','波动 偏微分方程',s`无源、均匀介质中的一维波动方程为

$$\partial_t^2 u=c^2\partial_x^2 u.$$

## 频域求解

对空间变量做 [[fourier|傅里叶变换]]，假定边界项消失，得到独立的简谐振子

$$\partial_t^2\widehat u+c^2k^2\widehat u=0.$$`);
    note('heat','热传导方程','方程','扩散 偏微分方程',s`均匀一维介质在无限直线上的常系数扩散满足 $\partial_t u=D\partial_x^2u$，$D>0$。对空间做傅里叶变换得到

$$\widehat u(k,t)=e^{-Dk^2t}\widehat u(k,0).$$

大波数分量更快衰减。`);
    note('oscillator','简谐振子','模型','振动 经典力学',s`无阻尼线性回复力 $F=-kx$ 作用于质量 $m$，$k,m>0$。

$$\ddot x+\omega_0^2x=0,\qquad \omega_0=\sqrt{k/m}$$

通解是同频正弦、余弦的线性组合。`);
    note('filter','线性滤波','应用','信号 频域',s`连续时间线性时不变系统的输出可写成输入与脉冲响应的卷积。若两者绝对可积，则

$$Y(\omega)=H(\omega)X(\omega).$$

函数 $H$ 刻画各频率的增益和相位。`);
    note('packet','波包','模型','叠加 传播',s`把不同波数的平面波按权重叠加，可得到空间局域的波形。

$$u(x,t)=\int A(k)e^{i(kx-\omega(k)t)}dk$$

在窄带一阶近似下，包络以群速度传播。`);
    note('dispersion','色散关系','定义','传播 频率',s`平面波 $e^{i(kx-\omega t)}$ 的角频率与波数的关系称为色散关系。代入一维无色散波动方程得 $\omega^2=c^2k^2$。`);
    note('group','群速度','定义','传播 频率',s`在中心波数附近线性化色散关系，波包的包络传播速度为

$$v_g=\left.\frac{d\omega}{dk}\right|_{k_0}.$$`);
    field='量子力学';
    note('state','量子态','定义','波函数 归一化',s`纯态对应希尔伯特空间中的一条射线。在一维位置表象中可选归一化代表元。

$$\int_{\mathbb R}|\psi(x)|^2 dx=1$$`);
    note('momentum','动量表象','定义','表象 波函数',s`一维动量波函数可由位置波函数的傅里叶变换得到。

$$\phi(p)=\frac{1}{\sqrt{2\pi\hbar}}\int_{\mathbb R}e^{-ipx/\hbar}\psi(x)\,dx$$

对平方可积态按等距延拓理解。`);
    note('quantum','薛定谔方程','方程','波函数 演化',s`在一维位置表象中，质量为 $m$、受标量势 $V$ 作用的非相对论粒子满足

$$i\hbar\partial_t\psi=\left(-\frac{\hbar^2}{2m}\partial_x^2+V\right)\psi.$$`);
    note('free','自由粒子','模型','演化 传播',s`在无限直线上令 $V=0$，平面波解给出

$$\omega(k)=\frac{\hbar k^2}{2m}.$$

在动量表象中，每个动量分量只积累相位。`);
    note('uncertainty','不确定性关系','定理','波函数 方差',s`对满足相应定义域条件的归一化态，位置与动量标准差满足

$$\sigma_x\sigma_p\geq\frac{\hbar}{2}.$$

无额外相位调制的最小不确定度高斯波包可达等号。`);
    field='推理示例';
    note('real','实数前提','假设','有序域','取 $x$ 为实数。','取 $x$ 为实数。');
    note('nonzero','非零前提','假设','有序域','假定 $x$ 非零。','假定 $x$ 非零。');
    note('positive','平方的正性','定理','有序域',s`非零实数的平方严格大于零。

## 证明

由 [[real|实数前提]] 和 [[nonzero|非零前提]]，有 $x>0$ 或 $-x>0$。正数相乘仍为正，两种情形都给出 $x^2>0$。`,'非零实数的平方严格大于零。');
    for (const id of ['real','nonzero']) supports.push({id:'given-'+id,kind:'foundation',conclusion:id+'-1',conditions:[],basis:'示例中明确给定的前提'});
    supports.push({id:'square',kind:'step',premises:['real-1','nonzero-1'],conclusion:'positive-1',conditions:[],
        ruleVersion:'ordered-field-1',basis:'有序域中，非零元及其相反数恰有一个为正，正数之积为正。'});

    link('fourier','使用','euler','用复指数同时表示正弦与余弦分量。');
    link('fourier','前提','integrable','绝对可积足以保证这里的积分存在。');
    link('fourier','实例','linear','积分对被积函数是线性的。');
    link('series','使用','orthogonal','利用基函数的正交性提取展开系数。');
    link('series','使用','euler','将三角函数改写为复指数。');
    link('orthogonal','定义依赖','inner','以零内积定义正交。');
    link('conv','前提','integrable','此处选用 L¹ 卷积。');
    link('convolution','使用','conv','将时域卷积展开为积分。');
    link('convolution','使用','fourier','分离复指数后分别识别两个变换。');
    link('plancherel','使用','fourier','在稠密子空间上构造等距延拓。');
    link('plancherel','使用','inner','将平方可积函数的内积转为能量。');
    link('derivative','使用','fourier','将导数代入积分核。');
    link('derivative','使用','parts','把求导转移到变换核上。');
    link('spectral','使用','fourier','由变换核指数相加得到频移。');
    link('gaussian','使用','derivative','将高斯函数的一阶微分方程转到频域。');
    link('wave','使用','derivative','二阶空间导数变为波数平方的负值。');
    link('wave','化为','oscillator','逐波数得到常系数振动方程。',[{scope:'介质',name:'均匀',value:true}]);
    link('heat','使用','derivative','空间微分化为波数乘法。');
    link('heat','使用','gaussian','扩散传播子在波数域是高斯函数。');
    link('filter','使用','convolution','把卷积输出化成频域乘法。');
    link('filter','实例','linear','滤波满足叠加原理。');
    link('packet','使用','fourier','叠加积分可视作空间逆变换。');
    link('packet','使用','dispersion','各波数分量的相位速度由色散关系给定。');
    link('group','定义依赖','dispersion','取色散曲线的斜率。');
    link('packet','使用','group','窄带近似下描述包络移动。');
    link('wave','导出','dispersion','平面波代入方程得到频率与波数关系。');
    link('momentum','使用','fourier','以波数 p/ℏ 作为变换变量。');
    link('momentum','使用','plancherel','变量替换后保持归一化。');
    link('momentum','使用','state','两种表象描述同一纯态。');
    link('state','定义依赖','inner','用内积定义归一化。');
    link('quantum','使用','state','指定纯态的时间演化。');
    link('free','使用','quantum','取零势能。');
    link('free','使用','momentum','动量表象下自由哈密顿量对角化。');
    link('free','导出','dispersion','由自由粒子平面波解得到二次色散。');
    link('uncertainty','使用','momentum','用动量概率密度计算方差。');
    link('uncertainty','例证','gaussian','最小不确定度高斯态达到下界。');
    link('positive','前提','real','在实数有序域中讨论符号。');
    link('positive','前提','nonzero','排除零点处的等号。');
    return {action:'add',parentNoteId:'root',nodes,assertions,supports};
}
